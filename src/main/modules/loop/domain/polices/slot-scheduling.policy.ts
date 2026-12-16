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
  // browserHeld — живое приложение держит или ждёт другой слот (очередь к браузеру включена): тогда слот берёт
  // готовую задачу без браузера, а задачу с браузером не берёт вовсе, пока браузер не освободится: две задачи
  // с браузером не идут одновременно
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
      ) ?? null
    );
  }

  // Готовые задачи есть, но все ждут занятый браузер: слоту нечего взять только из-за него, а не из-за задачи,
  // которая идёт одна
  public waitsForBrowser(
    ready: BacklogItemRecord[],
    busy: BusySlot[],
    config: ProjectConfig,
    browserHeld: boolean,
  ): boolean {
    if (!browserHeld || busy.some(slot => this.isExclusive(slot.tags, config.parallel)))
      return false;
    const taken = new Set(busy.flatMap(slot => (slot.itemId ? [slot.itemId] : [])));
    const free = ready.filter(item => !taken.has(item.id));
    return free.length > 0 && free.every(item => this.profiles.usesBrowser(config, item.tags));
  }

  // Держит ли занятый слот живое приложение: его задача работает с браузером
  public holdsBrowser(slot: BusySlot, config: ProjectConfig): boolean {
    return slot.itemId !== null && this.profiles.usesBrowser(config, slot.tags);
  }
}
