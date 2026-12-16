import type { ParallelSettings, ProjectConfig } from '@shared/project-config';
import { SOLO_TAG } from '@shared/tasks';
import type { BacklogItemRecord } from '@shared/tasks';

import type { AgentProfilePolicy } from './agent-profile.policy';

// Занятый слот: задача бэклога (null — работа без задачи: ревью, сверка документации, планирование) и её метки
export interface BusySlot {
  itemId: string | null;
  tags: string[];
}

// Распределение задач по слотам параллельной работы. Порядок бэклога соблюдается: слот берёт первую готовую
// задачу, которую не взял другой слот. Задача с эксклюзивной меткой или solo идёт одна: она ждёт, пока освободятся остальные
// слоты, и всё это время новые задачи никто не берёт, иначе она ждала бы вечно
export class SlotSchedulingPolicy {
  public constructor(private readonly profiles: AgentProfilePolicy) {}

  public isExclusive(tags: string[], settings: ParallelSettings): boolean {
    return tags.some(tag => tag === SOLO_TAG || settings.exclusiveTags.includes(tag));
  }

  // undefined — свободных задач нет; null — задачи есть, но сейчас брать нельзя (идёт или ждёт эксклюзивная)
  // browserHeld — живое приложение сейчас держит другой слот (очередь к браузеру включена): тогда первой берётся
  // готовая задача без браузера, чтобы слот работал, а не ждал очереди. Задача с браузером не теряется: её возьмут,
  // как только браузер освободится, или сразу, если задач без браузера нет
  public pick(
    ready: BacklogItemRecord[],
    busy: BusySlot[],
    config: ProjectConfig,
    browserHeld: boolean,
  ): BacklogItemRecord | null | undefined {
    const settings = config.parallel;
    if (busy.some(slot => this.isExclusive(slot.tags, settings))) return null;
    const taken = new Set(busy.flatMap(slot => (slot.itemId ? [slot.itemId] : [])));
    const free = ready.filter(item => !taken.has(item.id));
    const first = free[0];
    if (!first) return undefined;
    if (this.isExclusive(first.tags, settings)) return busy.length === 0 ? first : null;
    if (!browserHeld || !this.profiles.usesBrowser(config, first.tags)) return first;
    return (
      free.find(
        item =>
          !this.isExclusive(item.tags, settings) && !this.profiles.usesBrowser(config, item.tags),
      ) ?? first
    );
  }

  // Держит ли занятый слот живое приложение: его задача работает с браузером
  public holdsBrowser(slot: BusySlot, config: ProjectConfig): boolean {
    return slot.itemId !== null && this.profiles.usesBrowser(config, slot.tags);
  }
}
