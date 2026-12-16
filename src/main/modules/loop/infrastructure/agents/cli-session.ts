import { clipAgentEvent } from '@shared/loop';
import type { AgentEvent } from '@shared/loop';

import type { InputChannel, ProcessRunner } from '../../../../platform/process/process-runner';
import { t } from '../../../../shared/i18n';
import type {
  AgentLimitSignal,
  AgentSessionRequest,
  AgentSessionResult,
  SessionTokens,
} from '../../application/ports/agent-runner.port';

import { AgentLogWriter } from './agent-log';

// Разборщик вывода агента: получает куски stdout, отдаёт события и, если агент его сообщает, расход
export interface AgentOutputParser {
  push(chunk: string): void;
  flush(): void;
  readonly usage: { costUsd: number | null; turns: number | null };
  // Агент прислал итог сессии: дальше процесс должен только выйти
  readonly finished: boolean;
  // Сессия, которую агент умеет продолжить; null — не умеет или ещё не сообщил
  readonly sessionId: string | null;
  // Лимит подписки, о котором агент сообщил событием потока (Claude — rate_limit_event); null — не сообщал
  readonly limit: AgentLimitSignal | null;
  // Тексты ошибок и сообщений вне потока: по ним, а не по всему выводу, узнаётся лимит у агентов без события
  readonly errors: string[];
  // Итоговый ответ агента целиком, без обрезки событий журнала; null — агент итог не выделяет
  readonly answer: string | null;
  // Токены сессии по моделям; null — агент их не сообщает
  readonly tokens: SessionTokens | null;
}

export interface CliSession {
  binary: string;
  args: string[];
  // Промпт идёт на stdin: так не упираемся в длину командной строки Windows
  input: string;
  parser: (emit: (event: AgentEvent) => void) => AgentOutputParser;
  // Агент читает сообщения с ввода, пока работает: так в ввод записывается сообщение человека. Без него ввод
  // закрывается сразу после промпта
  message?: (text: string) => string;
}

// Общий запуск сессии любого CLI агента: события в окно и в лог, stderr отдельными событиями, итог для цикла
export async function runCliSession(
  processes: ProcessRunner,
  session: CliSession,
  request: AgentSessionRequest,
): Promise<AgentSessionResult> {
  const log = await AgentLogWriter.open(request.logPath);
  let seq = 0;
  const emit = (event: AgentEvent): void => {
    seq += 1;
    const numbered = { ...event, seq };
    log.write(clipAgentEvent(numbered));
    request.onEvent(numbered);
  };
  const parser = session.parser(emit);
  // CLI иногда не выходит после итога (зависает на завершении): после паузы процесс добивается, итерация идёт дальше
  const exitStop = new AbortController();
  let exitTimer: NodeJS.Timeout | null = null;
  const stderr: string[] = [];
  const inbox = session.message ? request.inbox : undefined;
  let input: InputChannel | null = null;
  // Итог пришёл: сообщения больше не принимаются, ввод закрывается, и агент выходит
  const closeInput = (): void => {
    inbox?.connect(null);
    input?.end();
    input = null;
  };
  const result = await processes.run(session.binary, session.args, {
    cwd: request.cwd,
    env: request.env,
    ...(request.pathPrefix ? { pathPrefix: request.pathPrefix } : {}),
    input: session.input,
    ...(inbox && session.message
      ? {
          openInput: (channel: InputChannel) => {
            input = channel;
            const encode = session.message;
            inbox.connect(text => {
              emit({
                seq: 0,
                at: new Date().toISOString(),
                kind: 'system',
                text: t('journal:agent.humanMessage', { text }),
                tool: null,
                isError: false,
              });
              channel.write(encode ? encode(text) : text);
            });
          },
        }
      : {}),
    timeoutMs: request.timeoutMs,
    signal: AbortSignal.any([request.signal, exitStop.signal]),
    onSpawn: request.onSpawn,
    onStdout: chunk => {
      parser.push(chunk);
      if (parser.finished) closeInput();
      if (parser.finished && exitTimer === null)
        exitTimer = setTimeout(() => exitStop.abort(), EXIT_GRACE_MS);
    },
    onStderr: chunk => {
      const text = chunk.trim();
      if (text) stderr.push(text);
      if (text)
        emit({
          seq: 0,
          at: new Date().toISOString(),
          kind: 'stderr',
          text,
          tool: null,
          isError: true,
        });
    },
  });
  closeInput();
  if (exitTimer !== null) clearTimeout(exitTimer);
  const hungOnExit = exitStop.signal.aborted && !request.signal.aborted;
  if (hungOnExit) {
    const text = t('journal:agent.hungExit', { seconds: EXIT_GRACE_MS / 1000 });
    emit({
      seq: 0,
      at: new Date().toISOString(),
      kind: 'system',
      text,
      tool: null,
      isError: false,
    });
  }
  parser.flush();
  await log.close();
  return {
    exitCode: result.code,
    timedOut: result.timedOut,
    aborted: result.aborted && !hungOnExit,
    hungOnExit,
    sessionId: parser.sessionId,
    answer: parser.answer,
    transcript: result.output,
    limit: parser.limit,
    errorText: [...parser.errors, ...stderr].join('\n').slice(-MAX_ERROR_TEXT),
    costUsd: parser.usage.costUsd,
    turns: parser.usage.turns,
    tokens: parser.tokens,
  };
}

const MAX_ERROR_TEXT = 8000;
// Сколько ждать выхода процесса после итога сессии
const EXIT_GRACE_MS = 60_000;

// Деление потока на строки: кусок stdout может оборваться посреди строки
export class LineBuffer {
  private buffer = '';

  public constructor(private readonly onLine: (line: string) => void) {}

  public push(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      this.onLine(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
    }
  }

  public flush(): void {
    if (this.buffer.trim()) this.onLine(this.buffer);
    this.buffer = '';
  }
}
