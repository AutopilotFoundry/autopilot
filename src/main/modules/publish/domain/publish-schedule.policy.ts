import type { PublishChannel, PublishMode } from '@shared/content';
import type { PublicationAction, PublicationStatus } from '@shared/publish';

// Статистика вышедших роликов собирается, пока они свежие: потом просмотры почти не меняются
const STATS_WINDOW_DAYS = 30;
const STATS_EVERY_MS = 6 * 3600_000;

// Расписание публикаций и переходы их состояний
export class PublishSchedulePolicy {
  // Ролик готов: при одобрении человеком ждёт его, иначе встаёт в расписание
  public afterRender(mode: PublishMode): PublicationStatus {
    return mode === 'auto' ? 'scheduled' : 'review';
  }

  // Ближайшее свободное время канала: время из списка, не занятое другой публикацией этого канала;
  // без списка — сразу
  public nextSlot(channel: PublishChannel, taken: string[], now: Date): string {
    if (channel.times.length === 0) return now.toISOString();
    const busy = new Set(taken);
    for (let day = 0; day < 60; day++) {
      for (const time of [...channel.times].sort()) {
        const [hours = 0, minutes = 0] = time.split(':').map(part => Number.parseInt(part, 10));
        const slot = new Date(now);
        slot.setDate(slot.getDate() + day);
        slot.setHours(hours, minutes, 0, 0);
        const iso = slot.toISOString();
        if (slot > now && !busy.has(iso)) return iso;
      }
    }
    return now.toISOString();
  }

  // Что действие человека делает с публикацией; null — в этом состоянии действие не применимо
  public apply(action: PublicationAction, status: PublicationStatus): PublicationStatus | null {
    switch (action) {
      case 'approve':
        return status === 'review' ? 'scheduled' : null;
      case 'reject':
        return status === 'review' || status === 'scheduled' || status === 'failed'
          ? 'rejected'
          : null;
      case 'retry':
        return status === 'failed' ? 'scheduled' : null;
      case 'now':
        return status === 'review' || status === 'scheduled' || status === 'failed'
          ? 'scheduled'
          : null;
    }
  }

  public statsDue(publishedAt: string, statsAt: string | null, now: Date): boolean {
    const age = now.getTime() - new Date(publishedAt).getTime();
    if (age > STATS_WINDOW_DAYS * 86_400_000) return false;
    return !statsAt || now.getTime() - new Date(statsAt).getTime() >= STATS_EVERY_MS;
  }

  public get statsWindowDays(): number {
    return STATS_WINDOW_DAYS;
  }
}
