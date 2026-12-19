import { DomainError } from '../../../../shared/domain-error';
import { t } from '../../../../shared/i18n';

const REQUEST_TIMEOUT_MS = 10 * 60_000;
const ERROR_CHARS = 600;

// Запрос к API площадки; не 2xx — ошибка с началом ответа
export async function call(
  url: string,
  init: RequestInit & { signal: AbortSignal },
  platform: string,
): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.any([init.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  });
  if (!response.ok) {
    const text = (await response.text().catch(() => '')).slice(0, ERROR_CHARS);
    throw new DomainError(
      'publish-failed',
      t('errors:publishFailed', { platform, status: response.status, text }),
    );
  }
  return response;
}

export function credentials<T>(text: string, parse: (value: unknown) => T, platform: string): T {
  try {
    return parse(JSON.parse(text));
  } catch {
    throw new DomainError('publish-credentials', t('errors:publishCredentials', { platform }));
  }
}

export function caption(title: string, description: string, hashtags: string[]): string {
  const tags = hashtags.map(tag => (tag.startsWith('#') ? tag : `#${tag}`)).join(' ');
  return [title, description, tags].filter(Boolean).join('\n\n');
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DomainError('publish-aborted', t('errors:publishAborted')));
      },
      { once: true },
    );
  });
}
