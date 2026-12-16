import { createServer } from 'node:net';

// Свободен ли порт на этой машине: пробное прослушивание на всех адресах. Занятый (dev-сервер человека, другой слот)
// или запрещённый порт — не свободен
export function isPortFree(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen({ port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}
