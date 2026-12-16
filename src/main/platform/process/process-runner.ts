import crossSpawn from 'cross-spawn';
import { spawn } from 'node:child_process';
import { delimiter } from 'node:path';

import { terminateTree } from './process-tree';
import { IS_WINDOWS } from './shell-environment';
import type { ShellEnvironment } from './shell-environment';

export interface RunOptions {
  cwd: string;
  env?: Record<string, string>;
  // Папка в начало PATH: так сессия агента находит команду autopilot приложения раньше любой другой
  pathPrefix?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
  onSpawn?: (pid: number) => void;
  // Текст на stdin: так передаётся промпт агенту, командная строка Windows ограничена по длине
  input?: string;
  // Ввод остаётся открытым после input: вызывающий дописывает в него и закрывает сам (сообщения в идущую сессию)
  openInput?: (channel: InputChannel) => void;
  // Итог — по выходу самого процесса, а не по закрытию вывода: серверы, которые команда оставила в фоне
  // с унаследованным выводом, не задерживают её
  settleOnExit?: boolean;
}

export interface InputChannel {
  write(text: string): void;
  end(): void;
}

export interface RunResult {
  code: number | null;
  // Общий вывод stdout и stderr; длинный обрезается с начала — проверкам нужен хвост
  output: string;
  timedOut: boolean;
  aborted: boolean;
}

const MAX_OUTPUT = 2_000_000;
const KILL_GRACE_MS = 5_000;
const EXIT_DRAIN_MS = 200;

// Запуск процессов: таймаут и остановка убирают и всех потомков (npx, tsc, node)
export class ProcessRunner {
  public constructor(private readonly environment: ShellEnvironment) {}

  // Команда пользователя из конфигурации проекта: выполняется его оболочкой
  public shell(command: string, options: RunOptions): Promise<RunResult> {
    return this.run(this.environment.shell, this.environment.commandArgs(command), options);
  }

  private env(options: RunOptions): Record<string, string> {
    const env = { ...this.environment.variables, ...options.env };
    if (!options.pathPrefix) return env;
    // На Windows переменная называется Path, регистр в окружении сохраняется
    const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH') ?? 'PATH';
    const current = env[key];
    return {
      ...env,
      [key]: current ? `${options.pathPrefix}${delimiter}${current}` : options.pathPrefix,
    };
  }

  public run(file: string, args: string[], options: RunOptions): Promise<RunResult> {
    return new Promise(resolve => {
      let output = '';
      let timedOut = false;
      let aborted = false;
      let settled = false;

      // На Windows CLI из npm — обёртки .cmd: spawn не ищет их по PATHEXT и не запускает без cmd.exe.
      // cross-spawn находит файл по PATH и экранирует аргументы для cmd.exe
      const child = (IS_WINDOWS ? crossSpawn : spawn)(file, args, {
        cwd: options.cwd,
        env: this.env(options),
        // Своя группа процессов на macOS и Linux; на Windows detached открыл бы отдельную консоль
        detached: !IS_WINDOWS,
        windowsHide: true,
        stdio: [options.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      if (options.input !== undefined && child.stdin) {
        const stdin = child.stdin;
        stdin.on('error', () => undefined);
        if (options.openInput) {
          stdin.write(options.input);
          options.openInput({
            write: text => {
              if (stdin.writable) stdin.write(text);
            },
            end: () => stdin.end(),
          });
        } else stdin.end(options.input);
      }
      if (child.pid !== undefined) options.onSpawn?.(child.pid);

      const killGroup = (): void => {
        if (child.pid === undefined || child.exitCode !== null) return;
        terminateTree(child.pid, false);
        setTimeout(() => {
          if (child.exitCode === null && child.pid !== undefined) terminateTree(child.pid, true);
        }, KILL_GRACE_MS).unref();
      };

      const collect = (chunk: string): void => {
        output += chunk;
        if (output.length > MAX_OUTPUT) output = output.slice(output.length - MAX_OUTPUT);
      };

      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        collect(chunk);
        options.onStdout?.(chunk);
      });
      child.stderr?.on('data', (chunk: string) => {
        collect(chunk);
        options.onStderr?.(chunk);
      });

      const timer =
        options.timeoutMs === undefined
          ? null
          : setTimeout(() => {
              timedOut = true;
              killGroup();
            }, options.timeoutMs);

      const onAbort = (): void => {
        aborted = true;
        killGroup();
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });
      if (options.signal?.aborted) onAbort();

      const finish = (code: number | null): void => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        options.signal?.removeEventListener('abort', onAbort);
        resolve({ code, output, timedOut, aborted });
      };
      child.on('error', error => {
        collect(`\n${error.message}\n`);
        finish(null);
      });
      child.on('close', code => finish(code));
      child.on('exit', code => {
        if (!options.settleOnExit) return;
        // Хвост вывода успевает дойти, затем каналы закрываются: фоновым процессам писать больше некуда
        setTimeout(() => {
          finish(code);
          child.stdout?.destroy();
          child.stderr?.destroy();
        }, EXIT_DRAIN_MS);
      });
    });
  }
}
