import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import type { ChatArchiveEntry, ChatMessage, ChatProposal, ChatState } from '@shared/chat';
import { attachmentsText } from '@shared/loop';
import type { AgentEvent } from '@shared/loop';
import { agentChain, limitKey, withAccounts } from '@shared/project-config';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { BacklogMarkdownPolicy, BacklogService } from '../../backlog';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, Project, ProjectService } from '../../project';
import type { ChatPromptPolicy } from '../domain/chat-prompt.policy';
import type { ChatProposalPolicy } from '../domain/chat-proposal.policy';

import type { ChatStorePort, StoredChat } from './ports/chat-store.port';
import type { ReadOnlyAgent, ReadOnlyWorkspace } from './read-only-agent';

// Ответ собеседника длится не дольше этого: обсуждение не должно висеть часами
const TURN_TIMEOUT_MS = 30 * 60_000;
const RECENT_ITERATIONS = 12;
// Сколько открытых, сделанных и заблокированных задач видит собеседник сразу; остальное он ищет сам
const CONTEXT_TASKS = 40;
const MAX_ACTIVITY = 160;
const MAX_MESSAGE = 20_000;
const PUBLISH_MS = 300;

export interface ChatServiceDeps {
  projects: ProjectService;
  files: LoopFilesPort;
  iterations: IterationRepositoryPort;
  backlog: BacklogService;
  markdown: BacklogMarkdownPolicy;
  reader: ReadOnlyAgent;
  store: ChatStorePort;
  proposals: ChatProposalPolicy;
  prompts: ChatPromptPolicy;
  bus: EventBus;
  clock: Clock;
  // Фаза цикла проекта для контекста: «идёт итерация», «остановлен»
  loopPhase: (projectId: string) => string;
}

interface LiveTurn {
  stop: AbortController;
  activity: string | null;
  draft: string | null;
}

// Обсуждение проекта с агентом: ход за ходом, агент только читает, правки приходят предложениями.
// Claude продолжает ту же сессию (--resume), другие агенты получают историю разговора в промпте.
// Лимит агента передаёт ход следующему в очереди проекта
export class ChatService {
  private readonly live = new Map<string, LiveTurn>();
  private readonly pending = new Set<string>();

  public constructor(private readonly deps: ChatServiceDeps) {}

  public async state(projectId: string): Promise<ChatState> {
    const project = await this.deps.projects.get(projectId);
    const chat = await this.deps.store.read(project);
    const turn = this.live.get(projectId);
    return {
      messages: chat.messages,
      contextTokens: chat.contextTokens,
      busy: turn !== undefined,
      activity: turn?.activity ?? null,
      draft: turn?.draft ?? null,
    };
  }

  public async send(projectId: string, text: string, attachments: string[]): Promise<ChatState> {
    const message = text.trim() || (attachments.length > 0 ? t('journal:chat.seeAttachments') : '');
    if (!message) throw new DomainError('chat-empty', t('errors:chatEmpty'));
    if (message.length > MAX_MESSAGE)
      throw new DomainError('chat-long', t('errors:chatLong', { max: MAX_MESSAGE }));
    if (this.live.has(projectId)) throw new DomainError('chat-busy', t('errors:chatBusyWait'));
    const project = await this.deps.projects.get(projectId);
    // Проверка, что вложения есть в папке проекта; агент получает их пути вместе с сообщением
    const paths = await this.deps.projects.attachmentPaths(projectId, attachments);
    const chat = await this.deps.store.read(project);
    const history = chat.messages;
    chat.messages = [...history, { ...this.message('user', message), attachments }];
    await this.deps.store.write(project, chat);
    const turn: LiveTurn = { stop: new AbortController(), activity: null, draft: null };
    this.live.set(projectId, turn);
    await this.publish(project.id);
    void this.answer(project, history, message + attachmentsText(paths), turn)
      .catch(async (error: unknown) => {
        await this.appendAssistant(project, {
          text: '',
          error: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(async () => {
        this.live.delete(projectId);
        await this.publish(projectId);
      });
    return this.state(projectId);
  }

  public stop(projectId: string): void {
    this.live.get(projectId)?.stop.abort();
  }

  // Новый разговор: прежний уходит в архив, сессия агента начинается заново
  public async reset(projectId: string): Promise<ChatState> {
    if (this.live.has(projectId)) throw new DomainError('chat-busy', t('errors:chatBusyReset'));
    const project = await this.deps.projects.get(projectId);
    await this.deps.store.archive(project, this.deps.clock.now().toISOString());
    await this.publish(projectId);
    return this.state(projectId);
  }

  public async archives(projectId: string): Promise<ChatArchiveEntry[]> {
    return this.deps.store.archives(await this.deps.projects.get(projectId));
  }

  // Вернуться к прежнему разговору: Claude продолжит его сессию, остальные агенты получат историю в промпте
  public async restore(projectId: string, archiveId: string): Promise<ChatState> {
    if (this.live.has(projectId)) throw new DomainError('chat-busy', t('errors:chatBusySwitch'));
    const project = await this.deps.projects.get(projectId);
    await this.deps.store.restore(project, archiveId, this.deps.clock.now().toISOString());
    await this.publish(projectId);
    return this.state(projectId);
  }

  public async resolve(
    projectId: string,
    messageId: string,
    index: number,
    action: 'apply' | 'dismiss',
  ): Promise<ChatState> {
    const project = await this.deps.projects.get(projectId);
    const chat = await this.deps.store.read(project);
    const message = chat.messages.find(item => item.id === messageId);
    const proposal = message?.proposals[index];
    if (!message || !proposal)
      throw new DomainError('proposal-missing', t('errors:proposalMissing'));
    if (proposal.status !== 'pending')
      throw new DomainError('proposal-done', t('errors:proposalDone'));
    if (action === 'apply') await this.apply(project, proposal);
    const resolved: ChatProposal = {
      ...proposal,
      status: action === 'apply' ? 'applied' : 'dismissed',
    };
    chat.messages = chat.messages.map(item =>
      item.id === messageId
        ? {
            ...item,
            proposals: item.proposals.map((entry, position) =>
              position === index ? resolved : entry,
            ),
          }
        : item,
    );
    await this.deps.store.write(project, chat);
    await this.publish(projectId);
    return this.state(projectId);
  }

  private async apply(project: Project, proposal: ChatProposal): Promise<void> {
    switch (proposal.kind) {
      case 'backlog': {
        // Задачи с названием уже открытой пропускаются: повторное применение ничего не дублирует
        const open = new Set((await this.deps.backlog.open(project.id)).map(item => item.title));
        const drafts = this.deps.markdown
          .drafts(proposal.content)
          .open.filter(draft => !open.has(draft.title));
        await this.deps.backlog.add(
          project.id,
          drafts,
          proposal.place,
          'human',
          null,
          this.deps.clock.now().toISOString(),
        );
        return;
      }
      case 'task': {
        // Открытая задача с тем же названием уже стоит: повторное применение её не дублирует
        const open = await this.deps.backlog.open(project.id);
        if (open.some(item => item.title === proposal.task.title))
          throw new DomainError('task-exists', t('errors:taskExists'));
        await this.deps.backlog.addSpecced(
          project.id,
          proposal.task,
          {
            goal: proposal.goal,
            requirements: proposal.requirements,
            outOfScope: proposal.outOfScope,
            subtasks: proposal.subtasks,
          },
          proposal.place,
          this.deps.clock.now().toISOString(),
        );
        return;
      }
      case 'edit':
        await this.deps.backlog.edit(
          project.id,
          proposal.edits,
          null,
          this.deps.clock.now().toISOString(),
        );
        return;
      case 'config': {
        const next = this.deps.proposals.applyConfig(project.config, proposal.patch);
        await this.deps.projects.updateConfig(project.id, next);
        return;
      }
      case 'note':
        await this.deps.projects.addNote(project.id, proposal.text, proposal.scope);
        return;
    }
  }

  private async answer(
    project: Project,
    history: ChatMessage[],
    message: string,
    turn: LiveTurn,
  ): Promise<void> {
    const chat = await this.deps.store.read(project);
    const context = await this.context(project);
    const failures: string[] = [];
    const chain = withAccounts(agentChain(project.config), project.config.agent.accounts);
    for (const setup of chain) {
      // Сессия принадлежит аккаунту: в чужой папке входа её не продолжить
      const key = limitKey(setup);
      // Продолжить можно только сессию того же агента; агенты без продолжения не сообщают её id
      const resumeSessionId = chat.sessionAgent === key ? chat.sessionId : null;
      const { model, effort } = setup.models.plan;
      const reply = await this.deps.reader.ask(this.workspace(project, 'chat'), {
        setup,
        model,
        effort,
        prompt: this.deps.prompts.prompt(context, history, message, resumeSessionId !== null),
        resumeSessionId,
        signal: turn.stop.signal,
        timeoutMs: TURN_TIMEOUT_MS,
        onEvent: event => {
          this.track(turn, event);
          this.publishSoon(project.id);
        },
      });
      if (reply.aborted) {
        await this.appendAssistant(project, {
          text: reply.texts.join('\n\n'),
          error: t('journal:chat.stopped'),
          agent: reply.agent,
          costUsd: reply.costUsd,
        });
        return;
      }
      if (reply.failure !== null) {
        failures.push(reply.failure);
        continue;
      }
      const extracted = this.deps.proposals.extract(
        reply.answer,
        reply.answer.includes('```autopilot-edit') ? await this.deps.backlog.open(project.id) : [],
      );
      const fresh = await this.deps.store.read(project);
      await this.deps.store.write(project, {
        ...fresh,
        sessionId: reply.sessionId,
        sessionAgent: reply.sessionId ? key : null,
        contextTokens: reply.contextTokens ?? fresh.contextTokens,
      });
      await this.appendAssistant(project, {
        text: extracted.text,
        proposals: extracted.proposals,
        agent: reply.agent,
        costUsd: reply.costUsd,
      });
      return;
    }
    await this.appendAssistant(project, {
      text: '',
      error: t('journal:chat.failed', { failures: failures.join('; ') }),
    });
  }

  // Папки проекта для чтения и лог сессии в его logs
  private workspace(project: Project, prefix: string): ReadOnlyWorkspace {
    return {
      workDir: project.workDir,
      dirs: [project.loopDir, ...project.config.repos.map(repo => project.repoDir(repo))],
      env: project.config.agent.env,
      logPath: join(
        project.logsDir,
        `${prefix}-${this.deps.clock.now().toISOString().replace(/[:.]/g, '-')}.jsonl`,
      ),
    };
  }

  private track(turn: LiveTurn, event: AgentEvent): void {
    if (event.kind === 'tool') {
      turn.activity = `${event.tool ?? t('journal:session.tool')} ${event.text}`.slice(
        0,
        MAX_ACTIVITY,
      );
    } else if (event.kind === 'text' && event.text.trim()) {
      turn.draft = event.text.trim();
      turn.activity = null;
    }
  }

  private async context(project: Project): Promise<Parameters<ChatPromptPolicy['prompt']>[0]> {
    const [backlog, blocked, done, failures, iterations] = await Promise.all([
      this.deps.backlog.outline(project.id, CONTEXT_TASKS, true),
      this.deps.backlog.finished(project.id, 'blocked', CONTEXT_TASKS, 0),
      this.deps.backlog.finished(project.id, 'done', CONTEXT_TASKS, 0),
      this.deps.files.read(project, 'failures'),
      this.deps.iterations.list(project.id, RECENT_ITERATIONS, null),
    ]);
    const closed = (items: typeof done.items): string =>
      items.map(item => `- ${item.title}${item.note ? ` (${item.note})` : ''}`).join('\n');
    return {
      projectName: project.name,
      config: project.config,
      loopDir: project.loopDir,
      repos: project.config.repos.map(repo => ({ name: repo.name, dir: project.repoDir(repo) })),
      backlog,
      blocked: closed(blocked.items),
      done: closed(done.items),
      failures: failures.content,
      iterations,
      loopPhase: this.deps.loopPhase(project.id),
    };
  }

  private async appendAssistant(
    project: Project,
    input: Partial<Pick<ChatMessage, 'text' | 'proposals' | 'agent' | 'costUsd' | 'error'>>,
  ): Promise<void> {
    const chat: StoredChat = await this.deps.store.read(project);
    chat.messages = [
      ...chat.messages,
      {
        ...this.message('assistant', input.text ?? ''),
        proposals: input.proposals ?? [],
        agent: input.agent ?? null,
        costUsd: input.costUsd ?? null,
        error: input.error ?? null,
      },
    ];
    await this.deps.store.write(project, chat);
  }

  private message(role: ChatMessage['role'], text: string): ChatMessage {
    return {
      id: randomUUID(),
      role,
      text,
      at: this.deps.clock.now().toISOString(),
      agent: null,
      costUsd: null,
      proposals: [],
      attachments: [],
      error: null,
    };
  }

  // Ход ответа приходит десятками событий: окно получает состояние не чаще раза в PUBLISH_MS
  private publishSoon(projectId: string): void {
    if (this.pending.has(projectId)) return;
    this.pending.add(projectId);
    setTimeout(() => {
      this.pending.delete(projectId);
      void this.publish(projectId);
    }, PUBLISH_MS);
  }

  private async publish(projectId: string): Promise<void> {
    this.deps.bus.publish({ type: 'chat', projectId, state: await this.state(projectId) });
  }
}
