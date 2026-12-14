import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import type { ChatMessage, ChatProposal, ChatState } from '@shared/chat';
import type { AgentEvent } from '@shared/loop';
import { agentChain, agentKey } from '@shared/project-config';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import type { IterationRepositoryPort } from '../../iteration';
import type { AgentRegistryPort, AgentSessionResult, LimitPolicy } from '../../loop';
import type { LoopFilesPort, Project, ProjectService } from '../../project';
import type { ChatPromptPolicy } from '../domain/chat-prompt.policy';
import type { ChatProposalPolicy } from '../domain/chat-proposal.policy';

import type { ChatStorePort, StoredChat } from './ports/chat-store.port';

// Ответ собеседника длится не дольше этого: обсуждение не должно висеть часами
const TURN_TIMEOUT_MS = 30 * 60_000;
const RECENT_ITERATIONS = 12;
const MAX_ACTIVITY = 160;
const MAX_MESSAGE = 20_000;
const PUBLISH_MS = 300;

export interface ChatServiceDeps {
  projects: ProjectService;
  files: LoopFilesPort;
  iterations: IterationRepositoryPort;
  agents: AgentRegistryPort;
  limits: LimitPolicy;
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
      busy: turn !== undefined,
      activity: turn?.activity ?? null,
      draft: turn?.draft ?? null,
    };
  }

  public async send(projectId: string, text: string): Promise<ChatState> {
    const message = text.trim();
    if (!message) throw new DomainError('chat-empty', 'Напиши сообщение');
    if (message.length > MAX_MESSAGE)
      throw new DomainError('chat-long', `Сообщение длиннее ${MAX_MESSAGE} символов`);
    if (this.live.has(projectId))
      throw new DomainError('chat-busy', 'Агент ещё отвечает: дождись ответа или останови его');
    const project = await this.deps.projects.get(projectId);
    const chat = await this.deps.store.read(project);
    const history = chat.messages;
    chat.messages = [...history, this.message('user', message)];
    await this.deps.store.write(project, chat);
    const turn: LiveTurn = { stop: new AbortController(), activity: null, draft: null };
    this.live.set(projectId, turn);
    await this.publish(project.id);
    void this.answer(project, history, message, turn)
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
    if (this.live.has(projectId))
      throw new DomainError('chat-busy', 'Агент ещё отвечает: останови его, потом начни заново');
    const project = await this.deps.projects.get(projectId);
    await this.deps.store.archive(project, this.deps.clock.now().toISOString());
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
    if (!message || !proposal) throw new DomainError('proposal-missing', 'Предложение не найдено');
    if (proposal.status !== 'pending')
      throw new DomainError('proposal-done', 'Предложение уже применено или отклонено');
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
        // Запись с версией: изменённый после предложения бэклог (цикл отметил задачу) не перезаписывается
        await this.deps.projects.writeFile(
          project.id,
          'backlog',
          proposal.content,
          proposal.baseMtimeMs,
        );
        this.deps.bus.publish({ type: 'files', projectId: project.id, keys: ['backlog'] });
        return;
      }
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
    for (const setup of agentChain(project.config)) {
      const runner = this.deps.agents.runnerFor(setup);
      const key = agentKey(setup);
      // Продолжить можно только сессию того же агента; агенты без продолжения не сообщают её id
      const resumeSessionId = chat.sessionAgent === key ? chat.sessionId : null;
      const { model, effort } = setup.models.plan;
      const texts: string[] = [];
      let final: string | null = null;
      const result: AgentSessionResult = await runner.run({
        cwd: project.workDir,
        prompt: this.deps.prompts.prompt(context, history, message, resumeSessionId !== null),
        resumeSessionId,
        model,
        effort,
        chrome: false,
        subagents: [],
        deniedPaths: [],
        deniedCommands: [],
        addDirs: [
          project.loopDir,
          ...project.config.repos.map(repo => project.repoDir(repo)),
        ].filter(dir => dir !== project.workDir),
        readOnly: true,
        env: { ...project.config.agent.env },
        extraArgs: setup.extraArgs,
        maxBudgetUsd: null,
        logPath: join(
          project.logsDir,
          `chat-${this.deps.clock.now().toISOString().replace(/[:.]/g, '-')}.jsonl`,
        ),
        timeoutMs: TURN_TIMEOUT_MS,
        signal: turn.stop.signal,
        onEvent: event => {
          this.track(turn, event, texts);
          if (event.kind === 'result' && !event.isError && event.text.trim()) final = event.text;
          this.publishSoon(project.id);
        },
        onSpawn: () => undefined,
      });
      if (result.aborted) {
        await this.appendAssistant(project, {
          text: texts.join('\n\n'),
          error: 'Ответ остановлен',
          agent: `${runner.label}, ${model}`,
          costUsd: result.costUsd,
        });
        return;
      }
      const limit = result.limit?.text ?? this.deps.limits.detect(result.errorText);
      if (limit !== null) {
        failures.push(`${runner.label}: лимит подписки, ${limit}`);
        continue;
      }
      const answer = final ?? texts.join('\n\n');
      if (!answer.trim()) {
        failures.push(
          `${runner.label}: пустой ответ${result.errorText ? ` — ${result.errorText.split('\n').pop() ?? ''}` : ''}`,
        );
        continue;
      }
      const backlog = await this.deps.files.read(project, 'backlog');
      const extracted = this.deps.proposals.extract(answer);
      const fresh = await this.deps.store.read(project);
      await this.deps.store.write(project, {
        ...fresh,
        sessionId: result.sessionId,
        sessionAgent: result.sessionId ? key : null,
      });
      await this.appendAssistant(project, {
        text: extracted.text,
        proposals: extracted.proposals.map(proposal =>
          proposal.kind === 'backlog' ? { ...proposal, baseMtimeMs: backlog.mtimeMs } : proposal,
        ),
        agent: `${runner.label}, ${model}`,
        costUsd: result.costUsd,
      });
      return;
    }
    await this.appendAssistant(project, {
      text: '',
      error: `Ни один агент очереди не ответил. ${failures.join('; ')}`,
    });
  }

  private track(turn: LiveTurn, event: AgentEvent, texts: string[]): void {
    if (event.kind === 'tool') {
      turn.activity = `${event.tool ?? 'инструмент'} ${event.text}`.slice(0, MAX_ACTIVITY);
    } else if (event.kind === 'text' && event.text.trim()) {
      texts.push(event.text.trim());
      turn.draft = event.text.trim();
      turn.activity = null;
    }
  }

  private async context(project: Project): Promise<Parameters<ChatPromptPolicy['prompt']>[0]> {
    const [backlog, blocked, done, failures, iterations] = await Promise.all([
      this.deps.files.read(project, 'backlog'),
      this.deps.files.read(project, 'blocked'),
      this.deps.files.read(project, 'done'),
      this.deps.files.read(project, 'failures'),
      this.deps.iterations.list(project.id, RECENT_ITERATIONS, null),
    ]);
    return {
      projectName: project.name,
      config: project.config,
      loopDir: project.loopDir,
      repos: project.config.repos.map(repo => ({ name: repo.name, dir: project.repoDir(repo) })),
      backlog: backlog.content,
      blocked: blocked.content,
      done: done.content,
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
