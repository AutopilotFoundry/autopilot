import type { AgentEvent } from '@shared/loop';

import type { ProcessRunner } from '../../../../platform/process/process-runner';
import type {
  AgentSessionRequest,
  AgentSessionResult,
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
}

export interface CliSession {
  binary: string;
  args: string[];
  // Промпт идёт на stdin: так не упираемся в длину командной строки Windows
  input: string;
  parser: (emit: (event: AgentEvent) => void) => AgentOutputParser;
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
    log.write(numbered);
    request.onEvent(numbered);
  };
  const parser = session.parser(emit);
  // CLI иногда не выходит после итога (зависает на завершении): после паузы процесс добивается, итерация идёт дальше
  const exitStop = new AbortController();
  let exitTimer: NodeJS.Timeout | null = null;
  const result = await processes.run(session.binary, session.args, {
    cwd: request.cwd,
    env: request.env,
    input: session.input,
    timeoutMs: request.timeoutMs,
    signal: AbortSignal.any([request.signal, exitStop.signal]),
    onSpawn: request.onSpawn,
    onStdout: chunk => {
      parser.push(chunk);
      if (parser.finished && exitTimer === null)
        exitTimer = setTimeout(() => exitStop.abort(), EXIT_GRACE_MS);
    },
    onStderr: chunk => {
      const text = chunk.trim();
      if (text)
        emit({
          seq: 0,
          at: new Date().toISOString(),
          kind: 'stderr',
          text: clip(text),
          tool: null,
          isError: true,
        });
    },
  });
  if (exitTimer !== null) clearTimeout(exitTimer);
  const hungOnExit = exitStop.signal.aborted && !request.signal.aborted;
  if (hungOnExit) {
    const text = `Процесс не вышел за ${EXIT_GRACE_MS / 1000} с после итога и остановлен`;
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
    transcript: result.output,
    costUsd: parser.usage.costUsd,
    turns: parser.usage.turns,
  };
}

const MAX_TEXT = 4000;
// Сколько ждать выхода процесса после итога сессии
const EXIT_GRACE_MS = 60_000;

export function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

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
