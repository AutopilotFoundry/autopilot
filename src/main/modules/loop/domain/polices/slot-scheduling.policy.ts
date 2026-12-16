import type { ParallelSettings } from '@shared/project-config';
import { SOLO_TAG } from '@shared/tasks';
import type { BacklogItemRecord } from '@shared/tasks';

// Занятый слот: задача бэклога (null — работа без задачи: ревью, сверка документации, планирование) и её метки
export interface BusySlot {
  itemId: string | null;
  tags: string[];
}

// Распределение задач по слотам параллельной работы. Порядок бэклога соблюдается: слот берёт первую готовую
// задачу, которую не взял другой слот. Задача с эксклюзивной меткой или solo идёт одна: она ждёт, пока освободятся остальные
// слоты, и всё это время новые задачи никто не берёт, иначе она ждала бы вечно
export class SlotSchedulingPolicy {
  public isExclusive(tags: string[], settings: ParallelSettings): boolean {
    return tags.some(tag => tag === SOLO_TAG || settings.exclusiveTags.includes(tag));
  }

  // undefined — свободных задач нет; null — задачи есть, но сейчас брать нельзя (идёт или ждёт эксклюзивная)
  public pick(
    ready: BacklogItemRecord[],
    busy: BusySlot[],
    settings: ParallelSettings,
  ): BacklogItemRecord | null | undefined {
    if (busy.some(slot => this.isExclusive(slot.tags, settings))) return null;
    const taken = new Set(busy.flatMap(slot => (slot.itemId ? [slot.itemId] : [])));
    const free = ready.filter(item => !taken.has(item.id));
    const first = free[0];
    if (!first) return undefined;
    if (!this.isExclusive(first.tags, settings)) return first;
    return busy.length === 0 ? first : null;
  }
}
