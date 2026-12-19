import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';

const REQUEST_TIMEOUT_MS = 120_000;
// Ответ провайдера в ошибке обрезается: человеку и агенту хватает начала
const ERROR_CHARS = 600;

// Запрос к API провайдера со сроком и остановкой цикла; не 2xx — ошибка с текстом ответа
export async function request(
  url: string,
  init: RequestInit & { signal: AbortSignal },
  provider: string,
): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(url, { ...init, signal: AbortSignal.any([init.signal, timeout]) });
  if (!response.ok) {
    const text = (await response.text().catch(() => '')).slice(0, ERROR_CHARS);
    throw new DomainError(
      'generator-failed',
      t('errors:generatorFailed', { provider, status: response.status, text }),
    );
  }
  return response;
}

export async function json(response: Response): Promise<unknown> {
  return response.json();
}

export async function download(
  url: string,
  signal: AbortSignal,
  provider: string,
): Promise<Buffer> {
  const response = await request(url, { signal }, provider);
  return Buffer.from(await response.arrayBuffer());
}

// Ожидание между опросами задания, прерываемое остановкой цикла
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DomainError('generator-aborted', t('errors:generatorAborted')));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new DomainError('generator-aborted', t('errors:generatorAborted')));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function dataUri(mime: string, data: Buffer): string {
  return `data:${mime};base64,${data.toString('base64')}`;
}

export function extensionOf(url: string, fallback: string): string {
  const match = /\.(\w{2,4})(?:\?|$)/.exec(new URL(url).pathname);
  return match?.[1]?.toLowerCase() ?? fallback;
}
