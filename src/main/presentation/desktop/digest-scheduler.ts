import type { DigestService } from '../../modules/report';
import type { SettingsRepository } from '../../modules/settings';
import type { DigestDelivery } from '../../platform/notify/digest-delivery';
import { t } from '../../shared/i18n';

const CHECK_MS = 60_000;
const LAST_SENT_KEY = 'digest-last-sent';

// Раз в минуту проверяет, пора ли отправить ежедневную сводку. День отправки сохраняется:
// перезапуск приложения не шлёт сводку второй раз, а пропущенная (компьютер спал) уходит при первой проверке после времени
export class DigestScheduler {
  private timer: NodeJS.Timeout | null = null;
  private sending = false;

  public constructor(
    private readonly settings: SettingsRepository,
    private readonly digest: DigestService,
    private readonly delivery: DigestDelivery,
  ) {}

  public start(): void {
    this.timer = setInterval(() => void this.tick(), CHECK_MS);
  }

  public stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // Отправка по кнопке «Отправить сейчас»: тот же текст, день отправки не меняется
  public async sendNow(): Promise<number> {
    const text = await this.digest.compose(this.settings.get().digest.withSummary);
    return this.delivery.send(text ?? t('desktop:digestEmpty'), this.target());
  }

  private async tick(): Promise<void> {
    const { digest } = this.settings.get();
    if (!digest.enabled || this.sending) return;
    const now = new Date();
    const today = now.toDateString();
    const [hours = 0, minutes = 0] = digest.time.split(':').map(Number);
    if (now.getHours() * 60 + now.getMinutes() < hours * 60 + minutes) return;
    if ((await this.settings.getValue(LAST_SENT_KEY)) === today) return;
    this.sending = true;
    try {
      const text = await this.digest.compose(digest.withSummary);
      if (text) await this.delivery.send(text, this.target());
      await this.settings.setValue(LAST_SENT_KEY, today);
    } catch (error) {
      console.error('[digest]', error);
    } finally {
      this.sending = false;
    }
  }

  private target() {
    const { digest, telegram } = this.settings.get();
    const token = this.settings.telegramToken();
    return {
      telegram: token && telegram.chatId ? { token, chatId: telegram.chatId } : null,
      webhookUrl: digest.webhookUrl,
    };
  }
}
