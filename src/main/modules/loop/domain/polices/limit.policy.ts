// Лимит подписки обрывает сессию: его узнаём по тексту ответа CLI
const LIMIT_PATTERN = /hit your [a-z ]*limit[^"\n]*/i;

export class LimitPolicy {
  public detect(text: string): string | null {
    return LIMIT_PATTERN.exec(text)?.[0] ?? null;
  }
}
