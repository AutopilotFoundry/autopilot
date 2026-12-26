import type { AgentEvent } from '@shared/loop';
import type { AgentSetup, Effort } from '@shared/project-config';

import { t } from '../../../shared/i18n';
import { accountEnv } from '../../loop';
import type { AgentRegistryPort, LimitPolicy } from '../../loop';

// Где агент читает: рабочая папка, остальные папки проекта и окружение; лог сессии — для разбора
export interface ReadOnlyWorkspace {
  workDir: string;
  dirs: string[];
  env: Record<string, string>;
  logPath: string;
}

export interface ReadOnlyRequest {
  setup: AgentSetup;
  model: string;
  effort: Effort;
  prompt: string;
  resumeSessionId: string | null;
  signal: AbortSignal;
  timeoutMs: number;
  onEvent: (event: AgentEvent) => void;
}

export interface ReadOnlyAnswer {
  // Итоговый ответ агента; пусто — агент не ответил (лимит, ошибка, остановка)
  answer: string;
  // Тексты, написанные по ходу: пригодятся, если ответ оборван
  texts: string[];
  sessionId: string | null;
  costUsd: number | null;
  // Контекст сессии на её самом большом запросе; null — агент токены не сообщает
  contextTokens: number | null;
  aborted: boolean;
  // Почему ответа нет: лимит подписки или ошибка; null — ответ есть или его остановили
  failure: string | null;
  limited: boolean;
  // Кто отвечал: агент и модель
  agent: string;
}

// Одна сессия агента только для чтения: Claude без инструментов правки, Codex в песочнице read-only, OpenCode агентом plan.
// Общая для обсуждения проекта и подсказок ИИ в формах
export class ReadOnlyAgent {
  public constructor(
    private readonly agents: AgentRegistryPort,
    private readonly limits: LimitPolicy,
  ) {}

  public async ask(
    workspace: ReadOnlyWorkspace,
    request: ReadOnlyRequest,
  ): Promise<ReadOnlyAnswer> {
    const runner = this.agents.runnerFor(request.setup);
    const texts: string[] = [];
    let final: string | null = null;
    const result = await runner.run({
      cwd: workspace.workDir,
      prompt: request.prompt,
      resumeSessionId: request.resumeSessionId,
      model: request.model,
      effort: request.effort,
      chrome: false,
      coAuthor: false,
      subagents: [],
      deniedPaths: [],
      deniedCommands: [],
      addDirs: workspace.dirs.filter(dir => dir !== workspace.workDir),
      readOnly: true,
      env: { ...workspace.env, ...accountEnv(request.setup) },
      pathPrefix: null,
      extraArgs: request.setup.extraArgs,
      maxBudgetUsd: null,
      logPath: workspace.logPath,
      timeoutMs: request.timeoutMs,
      signal: request.signal,
      onEvent: event => {
        if (event.kind === 'text' && event.text.trim()) texts.push(event.text.trim());
        if (event.kind === 'result' && !event.isError && event.text.trim()) final = event.text;
        request.onEvent(event);
      },
      onSpawn: () => undefined,
    });
    const agent = `${runner.label}, ${request.model}`;
    const base = {
      texts,
      sessionId: result.sessionId,
      costUsd: result.costUsd,
      contextTokens: result.tokens?.peakContext ?? null,
      agent,
    };
    if (result.aborted)
      return { ...base, answer: '', aborted: true, failure: null, limited: false };
    const limit = result.limit?.text ?? this.limits.detect(result.errorText);
    if (limit !== null)
      return {
        ...base,
        answer: '',
        aborted: false,
        failure: t('journal:chat.limit', { agent: runner.label, limit }),
        limited: true,
      };
    // Полный ответ из итога сессии: тексты событий обрезаны для журнала, а блок предложения в хвосте ответа
    const answer: string = result.answer ?? final ?? texts.join('\n\n');
    if (!answer.trim()) {
      const reason = result.timedOut
        ? t('journal:chat.timeout', { minutes: Math.round(request.timeoutMs / 60_000) })
        : result.errorText
          ? t('journal:chat.emptyWith', { error: result.errorText.split('\n').pop() ?? '' })
          : t('journal:chat.empty');
      return {
        ...base,
        answer: '',
        aborted: false,
        failure: `${runner.label}: ${reason}`,
        limited: false,
      };
    }
    return { ...base, answer, aborted: false, failure: null, limited: false };
  }
}
