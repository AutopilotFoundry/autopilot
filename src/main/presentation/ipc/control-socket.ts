import { chmodSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

import { t } from '../../shared/i18n';

import type { ApiRouter } from './api-router';

const requestSchema = z.object({ channel: z.string(), input: z.unknown() });
const MAX_REQUEST_BYTES = 1_000_000;

const IS_WINDOWS = process.platform === 'win32';

// Адрес сокета CLI: файл в папке данных на macOS и Linux, именованный канал на Windows.
// bin/autopilot.mjs вычисляет тот же адрес
export function controlSocketPath(userDataDir: string): string {
  return IS_WINDOWS
    ? `\\\\.\\pipe\\autopilot-${userInfo().username}`
    : join(userDataDir, 'control.sock');
}

// Сокет для CLI: строка JSON запроса → строка JSON ответа, те же вызовы, что у окна.
// Файл сокета доступен только владельцу; именованный канал Windows по умолчанию доступен только его создателю
export class ControlSocket {
  private server: Server | null = null;

  public constructor(
    private readonly path: string,
    private readonly router: ApiRouter,
  ) {}

  public listen(): void {
    if (!IS_WINDOWS) rmSync(this.path, { force: true });
    this.server = createServer(socket => this.serve(socket));
    this.server.listen(this.path, () => {
      if (!IS_WINDOWS) chmodSync(this.path, 0o600);
    });
  }

  public close(): void {
    this.server?.close();
    if (!IS_WINDOWS) rmSync(this.path, { force: true });
  }

  private serve(socket: Socket): void {
    let buffer = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_REQUEST_BYTES) {
        socket.destroy();
        return;
      }
      let newline = buffer.indexOf('\n');
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        void this.answer(line).then(reply => socket.write(`${reply}\n`));
        newline = buffer.indexOf('\n');
      }
    });
    socket.on('error', () => socket.destroy());
  }

  private async answer(line: string): Promise<string> {
    let json: unknown;
    try {
      json = JSON.parse(line);
    } catch {
      return JSON.stringify({
        ok: false,
        error: { code: 'invalid-json', message: t('errors:invalidJson') },
      });
    }
    const request = requestSchema.safeParse(json);
    if (!request.success)
      return JSON.stringify({
        ok: false,
        error: { code: 'invalid-request', message: t('errors:invalidRequest') },
      });
    return JSON.stringify(await this.router.handle(request.data.channel, request.data.input));
  }
}
