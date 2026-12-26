import { clipAgentEvent } from '@shared/loop';
import type { AgentEvent, LoopEvent } from '@shared/loop';
import {
  agentChain,
  limitKey,
  primaryAgent,
  protectedGlob,
  sessionModel,
  sessionSubagents,
  taskAuthor,
  withAccounts,
} from '@shared/project-config';
import type { AgentSetup, LoopSettings } from '@shared/project-config';

import type { Notifier } from '../../../platform/desktop/desktop';
import type { EventBus } from '../../../shared/event-bus';
import { currentLocale, formatDate, t } from '../../../shared/i18n';
import type { Iteration } from '../../iteration';
import { CONFIG_FILE_NAME, LOOP_FILE_NAMES, NOTES_FILE_NAME } from '../../project';
import { accountEnv, accountLabel } from '../domain/polices/account.policy';
import type { AgentProfile } from '../domain/polices/agent-profile.policy';
import type { CommandBanPolicy } from '../domain/polices/command-ban.policy';
import type { GitGuardPolicy } from '../domain/polices/git-guard.policy';
import type { LimitHit, LimitPolicy } from '../domain/polices/limit.policy';

import type { AgentTaskGateway, TaskAccess } from './agent-task.gateway';
import type {
  AgentRegistryPort,
  AgentRunnerPort,
  AgentSessionResult,
} from './ports/agent-runner.port';
import {
  browserAddendum,
  steerRestartAddendum,
  steerResumePrompt,
  steerRevertAddendum,
  steerReviewPrompt,
  steerReviewRestartAddendum,
  subagentRolesAddendum,
} from './prompt-renderer';
import { ProtectedFilesSnapshot } from './protected-files.snapshot';
import type { ProtectedPathsGuard } from './protected-paths.guard';
import type { RollbackService } from './rollback.service';
import type { RunContext } from './run-context';
import type { RepoHead } from './verification.service';

const SILENCE_CHECK_MS = 30_000;
// Запас после объявленного сброса лимита: часы агента и наши расходятся
const RESET_GRACE_MS = 60_000;

function formatReset(at: Date): string {
  return formatDate(at, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
const MAX_ACTION_TEXT = 200;

// Что сделала последняя сессия: по этому видно, работал ли агент вообще
interface SessionActivity {
  tools: number;
  startedAt: number;
}

export type SessionOutcome = 'done' | 'stopped';

export interface AgentCli {
  dir: string;
  socket: string;
}

export interface SessionRequest {
  iteration: Iteration;
  profile: AgentProfile;
  prompt: string;
  logPath: string;
  // Головы репозиториев на старте итерации: к ним откатывает поправка с откатом
  heads: RepoHead[];
  // Своя очередь агентов сессии (ревьюер); без неё — очередь проекта
  chain?: AgentSetup[];
  // Доступ сессии к бэклогу командой autopilot task; без него команда сессии недоступна
  tasks?: TaskAccess;
}

// Ответ инструмента Claude in Chrome, когда расширение не на связи
const BROWSER_DISCONNECTED =
  /browser extension is not connected|расширение[^.]{0,40}не подключено/i;

// Одна сессия агента. Лимит подписки обрывает её посреди работы: правки остаются, сессия ждёт сброса
// и повторяется в тот же лог. 'stopped' — цикл остановлен на лимите: человеком во время ожидания или сам по stopOnLimit
export class AgentSessionService {
  private readonly browserWarned = new WeakSet<RunContext>();
  public constructor(
    private readonly agents: AgentRegistryPort,
    private readonly limits: LimitPolicy,
    private readonly bans: CommandBanPolicy,
    private readonly bus: EventBus,
    private readonly notifier: Notifier,
    private readonly openProject: (projectId: string) => void,
    private readonly rollback: RollbackService,
    private readonly paths: ProtectedPathsGuard,
    private readonly gitGuard: GitGuardPolicy,
    private readonly taskGateway: AgentTaskGateway,
    // Команда autopilot для агентов: папка с обёрткой и адрес сокета приложения; null — не установлена
    private readonly agentCli: AgentCli | null,
  ) {}

  // Сессию ведёт первый агент очереди без лимита: основной, затем запасные по порядку. Лимит агента обрывает сессию,
  // она сразу повторяется следующим, и следующие сессии обходят его: до интервала проверки лимита или, с limitReturn stay,
  // до конца запуска.
  // Лимит у всей очереди — ожидание сброса основного, а с включённым stopOnLimit — остановка цикла:
  // правки итерации остаются в рабочих папках
  public async run(context: RunContext, request: SessionRequest): Promise<SessionOutcome> {
    // Сессия с браузером держит живое приложение до конца, со всеми повторами запасными агентами
    if (!request.profile.chrome) return this.runChain(context, request);
    const release = await context.holdLiveApp();
    try {
      return await this.runChain(context, request);
    } finally {
      release();
    }
  }

  private async runChain(context: RunContext, request: SessionRequest): Promise<SessionOutcome> {
    for (;;) {
      const config = context.project.config;
      const chain = withAccounts(request.chain ?? agentChain(config), config.agent.accounts);
      const index = chain.findIndex(item => !context.agentLimited(limitKey(item)));
      const setup = chain[index];
      if (setup === undefined) {
        if (!(await this.waitOrStop(context, request, t('journal:session.allAgents'))))
          return 'stopped';
        continue;
      }
      // Каждый агент очереди берёт модель того же профиля или свою модель метки задачи
      const runner = this.agents.runnerFor(setup);
      const label = accountLabel(runner.label, setup);
      request.iteration.workedBy(label);
      const hit = await this.runOnce(context, request, runner, setup);
      if (!hit) return 'done';
      const limit = hit.resetsAt
        ? t('journal:session.limitReset', { text: hit.text, at: formatReset(hit.resetsAt) })
        : hit.text;
      context.markAgentLimited(limitKey(setup), this.limitedFor(config.loop, hit));
      const next = chain.slice(index + 1).find(item => !context.agentLimited(limitKey(item)));
      const nextLabel = next
        ? `${accountLabel(this.agents.runnerFor(next).label, next)}, ${sessionModel(next, request.profile.profile, request.profile.tagModels).model}`
        : null;
      this.bus.publish({
        type: 'limit',
        projectId: context.project.id,
        agent: label,
        limit,
        next: nextLabel,
      });
      if (next) {
        const { model, effort } = sessionModel(
          next,
          request.profile.profile,
          request.profile.tagModels,
        );
        await context.log(
          'warn',
          t('journal:session.fallback', {
            agent: label,
            limit,
            provider: accountLabel(next.provider, next),
            model,
            effort,
          }),
        );
        continue;
      }
      if (!(await this.waitOrStop(context, request, `${label}: ${limit}`, hit.resetsAt)))
        return 'stopped';
    }
  }

  // Сколько обходить агента, упёршегося в лимит: stay — до конца запуска, probe — до объявленного сброса,
  // а без него — интервал проверки
  private limitedFor(loop: LoopSettings, hit: LimitHit): number | null {
    if (loop.limitReturn === 'stay') return null;
    if (hit.resetsAt) return Math.max(hit.resetsAt.getTime() - Date.now(), 0) + RESET_GRACE_MS;
    return loop.limitProbeMin * 60_000;
  }

  // Лимит определяется по сигналам агента, а не по всему выводу: событие лимита в потоке (Claude), затем
  // тексты ошибок — итог с ошибкой, события error, stderr, строки вне потока. Прочитанный агентом файл с теми же
  // словами лимитом не считается
  private limitOf(
    result: AgentSessionResult,
    setup: AgentSetup,
    session: SessionActivity,
  ): LimitHit | null {
    const fromText =
      this.limits.hit(result.errorText, new Date()) ??
      this.limits.custom(result.errorText, result.exitCode, setup.custom, new Date());
    if (result.limit === null)
      return (
        fromText ?? this.limits.unavailable(result, session.tools, Date.now() - session.startedAt)
      );
    return {
      text: fromText?.text ?? result.limit.text,
      resetsAt: result.limit.resetsAt ?? fromText?.resetsAt ?? null,
    };
  }

  // Лимит у всей очереди: остановка по stopOnLimit или ожидание сброса основного агента
  private async waitOrStop(
    context: RunContext,
    request: SessionRequest,
    reason: string,
    resetsAt: Date | null = null,
  ): Promise<boolean> {
    if (context.project.config.loop.stopOnLimit) {
      context.run.requestStop(t('journal:session.limitStopReason', { reason }));
      await context.log('warn', t('journal:session.limitStopping', { reason }));
      return false;
    }
    await context.log(
      'warn',
      resetsAt
        ? t('journal:session.limitWaitingUntil', { reason, at: formatReset(resetsAt) })
        : t('journal:session.limitWaiting', { reason }),
    );
    if (!(await this.waitForLimitReset(context, request.profile.model, resetsAt))) return false;
    context.clearAgentLimits();
    await context.log('info', t('journal:session.limitCleared'));
    return true;
  }

  // Возвращает лимит подписки, если сессия в него упёрлась.
  // Поправка человека или запрещённая команда останавливают сессию, и она продолжается с указанием: у Claude —
  // той же сессией (--resume, контекст сохраняется), у агентов без продолжения — заново с указанием в конце промпта
  private async runOnce(
    context: RunContext,
    { iteration, profile, prompt, logPath, heads, tasks }: SessionRequest,
    runner: AgentRunnerPort,
    setup: AgentSetup,
  ): Promise<LimitHit | null> {
    const project = context.project;
    const config = project.config;
    const snapshot = await ProtectedFilesSnapshot.take(project);
    const taskToken =
      tasks && this.agentCli
        ? this.taskGateway.open({
            projectId: project.id,
            iterationId: iteration.id,
            access: tasks,
            author: taskAuthor(config.workflow),
            planEdits: config.workflow.planEdits,
            now: () => context.now(),
            workDir: project.workDir,
            libraryDir: project.libraryDir,
            config,
          })
        : null;
    const guarded = await this.paths.capture(project);
    const stopAccepting = this.acceptHumanEdits(context, snapshot);
    const silence = this.watchSilence(context);
    const subagents = sessionSubagents(setup, config.subagents);
    // Агент без своих субагентов получает их роли в промпте и выполняет их сам. Правила браузера — каждой сессии
    const base =
      (runner.nativeSubagents ? prompt : prompt + subagentRolesAddendum(subagents)) +
      browserAddendum(profile.chrome && runner.browser);
    let input = base;
    let resumeSessionId: string | null = null;
    let steerReverts = 0;
    // Проверяющий (ревью, продакт-менеджер) код не меняет: указание человека он учитывает в своём решении
    const checker = profile.mode === 'review';
    const resumePrompt = checker ? steerReviewPrompt : steerResumePrompt;
    const { model, effort } = sessionModel(setup, profile.profile, profile.tagModels);
    const activity: SessionActivity = { tools: 0, startedAt: Date.now() };
    try {
      for (;;) {
        const { signal, inbox } = context.beginSession(resumePrompt);
        activity.tools = 0;
        activity.startedAt = Date.now();
        const result = await runner.run({
          cwd: project.workDir,
          prompt: input,
          resumeSessionId,
          inbox,
          model,
          effort,
          chrome: profile.chrome,
          coAuthor: config.loop.coAuthor,
          subagents,
          deniedCommands: this.gitGuard.claudeRules(config.loop),
          deniedPaths: config.protectedPaths.flatMap(item =>
            config.repos.map(repo => ({
              glob: `${project.repoDir(repo)}/${protectedGlob(item.pattern)}`,
              read: item.access === 'all',
            })),
          ),
          addDirs: config.repos
            .map(repo => project.repoDir(repo))
            .filter(dir => dir !== project.workDir),
          readOnly: false,
          env: {
            ...this.sessionEnv(config, setup),
            ...project.env,
            ...(taskToken && this.agentCli
              ? {
                  AUTOPILOT_TASK_TOKEN: taskToken,
                  AUTOPILOT_SOCKET: this.agentCli.socket,
                  // Язык ответов autopilot task — язык интерфейса, без лишнего запроса к приложению
                  AUTOPILOT_LOCALE: currentLocale(),
                }
              : {}),
          },
          pathPrefix: taskToken && this.agentCli ? this.agentCli.dir : null,
          extraArgs: setup.extraArgs,
          maxBudgetUsd: config.loop.maxSessionCostUsd > 0 ? config.loop.maxSessionCostUsd : null,
          logPath,
          timeoutMs: config.loop.iterationTimeoutMin * 60_000,
          signal,
          onEvent: event => {
            if (event.kind === 'tool') activity.tools += 1;
            silence.heard(event);
            this.trackTool(context, event);
            this.enforceBans(context, event);
            if (profile.chrome) this.watchBrowser(context, event);
            this.bus.publish({
              type: 'agent',
              projectId: project.id,
              iterationId: iteration.id,
              event: clipAgentEvent(event),
            });
          },
          onSpawn: pid => {
            iteration.attachAgent(pid);
            void context.saveIteration(iteration);
          },
        });
        const steer = context.endSession();
        context.run.clearTools();
        context.publishStatus();
        iteration.attachAgent(null);
        iteration.addUsage(result.costUsd, result.turns, result.tokens);
        await context.saveIteration(iteration);
        // Человек решил за проверяющего: сессия закончена, решение забирает проверка
        if (context.verdictPending && !context.signal.aborted) return null;
        if (steer !== null && !context.signal.aborted && steer.mode === 'revert') {
          // Откат ничего не теряет: коммиты попытки — в отдельной ветке, правки — в stash. Сессия начинается заново
          steerReverts += 1;
          const report = await this.rollback.rollback(
            heads,
            context.run.branch,
            iteration.number,
            `steer-${steerReverts}`,
          );
          for (const note of report.notes) await context.log('info', note);
          resumeSessionId = null;
          input = base + steerRevertAddendum(steer.text);
          await context.log('info', t('journal:session.steerReverted'));
          continue;
        }
        if (steer !== null && !context.signal.aborted) {
          resumeSessionId = result.sessionId;
          input = resumeSessionId
            ? resumePrompt(steer.text)
            : base +
              (checker ? steerReviewRestartAddendum(steer.text) : steerRestartAddendum(steer.text));
          await context.log(
            'info',
            resumeSessionId
              ? t('journal:session.steerResumed')
              : t('journal:session.steerRestarted'),
          );
          continue;
        }
        if (result.aborted) context.throwIfAborted();
        if (result.hungOnExit) await context.log('warn', t('journal:session.hungAfterResult'));
        if (result.timedOut)
          await context.log(
            'warn',
            t('journal:session.timeout', { minutes: config.loop.iterationTimeoutMin }),
          );
        return this.limitOf(result, setup, activity);
      }
    } finally {
      if (taskToken) this.taskGateway.close(taskToken);
      silence.stop();
      stopAccepting();
      const report = await guarded?.restore();
      if (report && report.restored.length > 0) {
        const text = t('journal:session.protectedRestored', {
          files: report.restored.join(', '),
        });
        await context.log('warn', text);
        this.notifier.notify(
          t('journal:session.protectedTitle', { project: project.name }),
          text,
          () => this.openProject(project.id),
        );
      }
      if (report && report.unguarded.length > 0)
        await context.log(
          'warn',
          t('journal:session.unguarded', { files: report.unguarded.join(', ') }),
        );
      const restored = await snapshot.restore();
      if (restored.length > 0) {
        await context.log(
          'warn',
          t('journal:session.loopFilesRestored', { files: restored.join(', ') }),
        );
      }
    }
  }

  // Окно сжатия контекста — настройка Claude Code, основного или запасного; другим агентам передаётся только окружение проекта
  private sessionEnv(
    config: RunContext['project']['config'],
    setup: AgentSetup,
  ): Record<string, string> {
    if (setup.provider !== 'claude') return { ...config.agent.env, ...accountEnv(setup) };
    return {
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(config.loop.autoCompactTokens),
      ...config.agent.env,
      ...accountEnv(setup),
    };
  }

  // Правки человека через приложение во время сессии не считаются правками агента
  private acceptHumanEdits(context: RunContext, snapshot: ProtectedFilesSnapshot): () => void {
    return this.bus.subscribe((event: LoopEvent) => {
      if (!('projectId' in event) || event.projectId !== context.project.id) return;
      if (event.type === 'config') void snapshot.accept(context.project, CONFIG_FILE_NAME);
      if (event.type === 'files') {
        if (event.keys.includes('prompt'))
          void snapshot.accept(context.project, LOOP_FILE_NAMES.prompt);
        if (event.keys.includes('fixPrompt'))
          void snapshot.accept(context.project, LOOP_FILE_NAMES.fixPrompt);
      }
      if (event.type === 'notes') void snapshot.accept(context.project, NOTES_FILE_NAME);
    });
  }

  // Прибор в шапке показывает текущую команду агента и сколько она идёт
  private trackTool(context: RunContext, event: AgentEvent): void {
    if (event.kind === 'tool') {
      context.run.toolStarted({
        tool: event.tool ?? t('journal:session.tool'),
        text: event.text,
        since: event.at,
      });
      context.publishStatus();
    } else if (event.kind === 'tool-result') {
      context.run.toolFinished();
      context.publishStatus();
    }
  }

  // Расширение Chrome не подключено: агент закроет UI задачу без проверки в браузере. Человек узнаёт об этом
  // один раз за запуск, с тем, что починить
  private watchBrowser(context: RunContext, event: AgentEvent): void {
    if (event.kind !== 'tool-result' || !BROWSER_DISCONNECTED.test(event.text)) return;
    if (this.browserWarned.has(context)) return;
    this.browserWarned.add(context);
    const text = t('journal:session.browserMissing');
    void context.log('warn', text);
    const project = context.project;
    this.notifier.notify(t('journal:session.browserTitle', { project: project.name }), text, () =>
      this.openProject(project.id),
    );
  }

  // Запрещённая команда: сессия останавливается вместе с командой и продолжается с объяснением запрета
  private enforceBans(context: RunContext, event: AgentEvent): void {
    if (event.kind !== 'tool') return;
    const loop = context.project.config.loop;
    const git = this.bans.match(event.text, this.gitGuard.patterns(loop));
    const pattern = git ?? this.bans.match(event.text, loop.bannedCommands);
    if (pattern === null) return;
    const steer = git
      ? t('agent:ban.git', { command: event.text })
      : t('agent:ban.pattern', { command: event.text, pattern });
    if (context.steer({ text: steer, mode: 'continue' }))
      void context.log('warn', t('journal:session.bannedStopped', { command: event.text }));
  }

  // Сторож тишины: агент долго не присылает событий — висит на долгой команде, ожидании или завис сам.
  // Сессию он не обрывает (долгий прогон бывает законным), а сообщает один раз на каждый период тишины
  private watchSilence(context: RunContext): {
    heard: (event: AgentEvent) => void;
    stop: () => void;
  } {
    const limitMs = context.project.config.loop.silenceAlertMin * 60_000;
    if (limitMs <= 0) return { heard: () => undefined, stop: () => undefined };
    let lastAt = Date.now();
    let lastAction = '';
    let alerted = false;
    const timer = setInterval(() => {
      if (alerted || Date.now() - lastAt < limitMs) return;
      alerted = true;
      const minutes = Math.round((Date.now() - lastAt) / 60_000);
      const text = lastAction
        ? t('journal:session.silentLast', { minutes, action: lastAction })
        : t('journal:session.silent', { minutes });
      void context.log('warn', text);
      const project = context.project;
      this.notifier.notify(t('journal:session.silentTitle', { project: project.name }), text, () =>
        this.openProject(project.id),
      );
    }, SILENCE_CHECK_MS);
    return {
      heard: event => {
        lastAt = Date.now();
        alerted = false;
        if (event.kind === 'tool')
          lastAction = `${event.tool ?? t('journal:session.tool')} ${event.text}`.slice(
            0,
            MAX_ACTION_TEXT,
          );
      },
      stop: () => clearInterval(timer),
    };
  }

  // Объявленный агентом сброс ждётся целиком, дальше раз в заданный интервал короткий запрос к той же модели:
  // ответ без лимита значит, что можно продолжать
  private async waitForLimitReset(
    context: RunContext,
    model: string,
    resetsAt: Date | null,
  ): Promise<boolean> {
    const interval = context.project.config.loop.limitProbeMin * 60_000;
    let first = resetsAt ? Math.max(resetsAt.getTime() - Date.now(), 0) + RESET_GRACE_MS : null;
    while (!context.run.stopRequested) {
      await context.wait('waiting-limit', first ?? interval);
      if (context.run.stopRequested) return false;
      // Проверяется первое звено очереди: основной агент под своим активным аккаунтом
      const { agent: settings } = context.project.config;
      const [primary] = withAccounts([primaryAgent(context.project.config)], settings.accounts);
      const output = await this.agents.runnerFor(settings).probe(model, context.project.workDir, {
        ...settings.env,
        ...(primary ? accountEnv(primary) : {}),
      });
      const probe =
        this.limits.hit(output, new Date()) ??
        this.limits.custom(output, null, context.project.config.agent.custom, new Date());
      if (!probe) return true;
      // Проверка сама сообщила новый срок сброса: ждём до него, а не по интервалу
      first = probe.resetsAt
        ? Math.max(probe.resetsAt.getTime() - Date.now(), 0) + RESET_GRACE_MS
        : null;
      await context.log(
        'info',
        probe.resetsAt
          ? t('journal:session.limitStillUntil', { at: formatReset(probe.resetsAt) })
          : t('journal:session.limitStill'),
      );
    }
    return false;
  }
}
