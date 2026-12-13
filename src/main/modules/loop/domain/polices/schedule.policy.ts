import type { LoopSettings } from '@shared/project-config';

const MINUTE = 60_000;
const WEEK_MINUTES = 7 * 24 * 60;

// Рабочее окно цикла по местному времени. Окно «23:00–08:00» переходит через полночь и относится к дню начала
export class SchedulePolicy {
  public isOpen(schedule: LoopSettings['schedule'], at: Date): boolean {
    if (!schedule.enabled) return true;
    const from = this.minutes(schedule.from);
    const to = this.minutes(schedule.to);
    const now = at.getHours() * 60 + at.getMinutes();
    const today = at.getDay();
    const yesterday = (today + 6) % 7;
    if (from === to) return schedule.days.includes(today);
    if (from < to) return schedule.days.includes(today) && now >= from && now < to;
    // Окно через полночь: вечерняя часть — сегодняшнего дня, утренняя — вчерашнего
    return (
      (schedule.days.includes(today) && now >= from) ||
      (schedule.days.includes(yesterday) && now < to)
    );
  }

  // Ближайшее открытие окна; null — окно никогда не откроется (не выбрано ни одного дня)
  public nextOpening(schedule: LoopSettings['schedule'], at: Date): Date | null {
    if (schedule.days.length === 0) return null;
    const start = new Date(at);
    start.setSeconds(0, 0);
    for (let step = 1; step <= WEEK_MINUTES; step += 1) {
      const candidate = new Date(start.getTime() + step * MINUTE);
      if (this.isOpen(schedule, candidate)) return candidate;
    }
    return null;
  }

  private minutes(time: string): number {
    const [hours = 0, minutes = 0] = time.split(':').map(Number);
    return hours * 60 + minutes;
  }
}
