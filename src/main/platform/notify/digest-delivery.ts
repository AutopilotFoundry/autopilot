import { t } from '../../shared/i18n';

// Доставка ежедневной сводки наружу: Telegram бот и любой вебхук (Slack, Discord, свой сервер — JSON с полем text)
const TELEGRAM_LIMIT = 4000;
const TIMEOUT_MS = 15_000;

export interface DigestTarget {
  telegram: { token: string; chatId: string } | null;
  webhookUrl: string | null;
}

export class DigestDelivery {
  // Возвращает число каналов, куда сводка ушла; ошибки каналов собираются в одно сообщение
  public async send(text: string, target: DigestTarget): Promise<number> {
    const errors: string[] = [];
    let sent = 0;
    if (target.telegram) {
      for (const chunk of this.chunks(text, TELEGRAM_LIMIT)) {
        const response = await this.post(
          `https://api.telegram.org/bot${target.telegram.token}/sendMessage`,
          {
            chat_id: target.telegram.chatId,
            text: chunk,
            disable_web_page_preview: true,
          },
        );
        if (!response.ok) {
          errors.push(`Telegram: ${response.status}`);
          break;
        }
      }
      if (errors.length === 0) sent += 1;
    }
    if (target.webhookUrl) {
      const response = await this.post(target.webhookUrl, { text, content: text });
      if (response.ok) sent += 1;
      else errors.push(t('errors:digestWebhook', { status: response.status }));
    }
    if (errors.length > 0)
      throw new Error(t('errors:digestNotDelivered', { errors: errors.join(', ') }));
    return sent;
  }

  private post(url: string, body: unknown): Promise<Response> {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  // Длинная сводка режется по строкам: Telegram принимает до 4096 символов в сообщении
  private chunks(text: string, limit: number): string[] {
    const result: string[] = [];
    let current = '';
    for (const line of text.split('\n')) {
      if (current.length + line.length + 1 > limit && current) {
        result.push(current);
        current = '';
      }
      current = current ? `${current}\n${line}` : line.slice(0, limit);
    }
    if (current) result.push(current);
    return result;
  }
}
