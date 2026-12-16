import type { ApiChannel, ApiInput, ApiOutput } from '@shared/api';

import { t } from './i18n';

// Ошибка главного процесса: текст уже написан для человека и показывается как есть
export class ApiError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function call<C extends ApiChannel>(
  channel: C,
  input: ApiInput<C>,
): Promise<ApiOutput<C>> {
  const result = await window.loop.invoke(channel, input);
  if (!result.ok) throw new ApiError(result.error.code, result.error.message);
  return result.value;
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  return t('ui:unknownError');
}
