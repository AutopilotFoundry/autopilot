import type { LoopEvent, LoopPhase } from '@shared/loop';

import type { ProjectService } from '../../modules/project';
import type { ReportService } from '../../modules/report';
import type { SettingsRepository } from '../../modules/settings';
import { escapeHtml } from '../../platform/telegram/telegram-client';
import type { OutgoingMessage, TelegramClient } from '../../platform/telegram/telegram-client';
import type { EventBus } from '../../shared/event-bus';
import { t } from '../../shared/i18n';

import { iterationMessage, reportText } from './telegram-format';

// Итерация публикуется много раз (каждое сохранение); отправленные помнятся, чтобы не слать дважды
const SENT_MEMORY = 500;

// События циклов в привязанный чат Telegram: итоги итераций, остановки с отчётом за запуск, лимиты подписки.
// Что слать, человек выбирает в приложении или командой /notify
export class TelegramEvents {
  private readonly sent = new Set<string>();
  private readonly phases = new Map<string, LoopPhase>();
  private unsubscribe: (() => void) | null = null;

  public constructor(
    private readonly client: TelegramClient,
    private readonly settings: SettingsRepository,
    private readonly bus: EventBus,
    private readonly projects: ProjectService,
    private readonly reports: ReportService,
  ) {}

  public start(): void {
    this.unsubscribe = this.bus.subscribe(
      event =>
        void this.handle(event).catch((error: unknown) =>
          console.warn('[telegram]', error instanceof Error ? error.message : error),
        ),
    );
  }

  public stop(): void {
    this.unsubscribe?.();
  }

  private async handle(event: LoopEvent): Promise<void> {
    const events = this.settings.get().telegram.events;
    if (event.type === 'iteration') {
      const iteration = event.iteration;
      if (iteration.outcome === 'running' || this.sent.has(iteration.id)) return;
      this.remember(iteration.id);
      if (
        events.iterations === 'off' ||
        (events.iterations === 'failures' && iteration.outcome !== 'rolled-back')
      )
        return;
      await this.deliver(iterationMessage(await this.projectName(iteration.projectId), iteration));
      return;
    }
    if (event.type === 'limit') {
      if (!events.limits) return;
      const name = escapeHtml(await this.projectName(event.projectId));
      const next = event.next
        ? t('telegram:events.fallback', { agent: escapeHtml(event.next) })
        : t('telegram:events.noFallback');
      await this.deliver({
        text: t('telegram:events.limit', {
          project: name,
          agent: escapeHtml(event.agent),
          next,
          limit: escapeHtml(event.limit),
        }),
        buttons: [[{ text: t('telegram:buttons.openProject'), data: `open:${event.projectId}` }]],
      });
      return;
    }
    if (event.type === 'status') {
      const { projectId, phase, message } = event.status;
      const previous = this.phases.get(projectId);
      this.phases.set(projectId, phase);
      if (phase !== 'stopped' || previous === undefined || previous === 'stopped' || !events.stops)
        return;
      const name = await this.projectName(projectId);
      const report = await this.reports.build(projectId, 'last-run').catch(() => null);
      const lines = [t('telegram:events.stopped', { project: escapeHtml(name) })];
      if (message) lines.push(`<i>${escapeHtml(message)}</i>`);
      if (report && report.iterations > 0) lines.push('', reportText(name, report));
      await this.deliver({
        text: lines.join('\n'),
        buttons: [
          [
            { text: t('telegram:buttons.runAgain'), data: `run:${projectId}` },
            { text: t('telegram:buttons.projectShort'), data: `open:${projectId}` },
          ],
        ],
      });
    }
  }

  private async deliver(message: OutgoingMessage): Promise<void> {
    const token = this.settings.telegramToken();
    const chatId = this.settings.get().telegram.chatId;
    if (!token || !chatId) return;
    await this.client.send(token, chatId, message);
  }

  private remember(id: string): void {
    if (this.sent.size >= SENT_MEMORY) this.sent.clear();
    this.sent.add(id);
  }

  private async projectName(projectId: string): Promise<string> {
    return (
      (await this.projects.get(projectId).catch(() => null))?.name ?? t('telegram:events.project')
    );
  }
}
