import { execFileSync } from 'node:child_process';

export const IS_WINDOWS = process.platform === 'win32';

// Оболочка для команд из конфигурации проекта и её окружение.
// На macOS и Linux приложение из Dock или меню не видит PATH из профиля: окружение берётся у логин-оболочки один раз.
// На Windows профиля оболочки нет, PATH процесса уже полный, команды выполняет cmd.exe
export class ShellEnvironment {
  public readonly shell: string;
  public readonly variables: Record<string, string>;

  public constructor() {
    this.shell = IS_WINDOWS ? (process.env.ComSpec ?? 'cmd.exe') : (process.env.SHELL ?? '/bin/sh');
    this.variables = { ...this.inherited(), ...(IS_WINDOWS ? {} : this.fromLoginShell()) };
  }

  // Аргументы, с которыми оболочка выполняет одну команду
  public commandArgs(command: string): string[] {
    return IS_WINDOWS ? ['/d', '/s', '/c', command] : ['-c', command];
  }

  private inherited(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) result[key] = value;
    }
    return result;
  }

  private fromLoginShell(): Record<string, string> {
    try {
      const output = execFileSync(this.shell, ['-ilc', 'env -0'], {
        encoding: 'utf8',
        timeout: 10_000,
      });
      const result: Record<string, string> = {};
      for (const entry of output.split('\0')) {
        const eq = entry.indexOf('=');
        if (eq > 0) result[entry.slice(0, eq)] = entry.slice(eq + 1);
      }
      return result;
    } catch {
      // Оболочка не ответила: остаётся окружение процесса; что CLI агента не нашёлся, видно в настройках
      return {};
    }
  }
}
