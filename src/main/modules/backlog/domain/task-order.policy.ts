import type { BacklogItemRecord } from '@shared/tasks';

import type { ItemState } from '../application/ports/backlog-repository.port';

// Порядок задач «после задачи X». Задача готова к работе, когда каждая её предшественница сделана, её ветка не ждёт
// слияния и её не ждёт проверка человеком. Удалённая предшественница порядок не держит; заблокированная держит, пока человек её не решит
export class TaskOrderPolicy {
  public isReady(item: BacklogItemRecord, states: Map<string, ItemState>): boolean {
    return item.after.every(id => {
      const state = states.get(id);
      return !state || this.isSettled(state);
    });
  }

  // Предшественницы, которые держат задачу: для подписи в бэклоге и журнале
  public holders(item: BacklogItemRecord, states: Map<string, ItemState>): ItemState[] {
    return item.after.flatMap(id => {
      const state = states.get(id);
      return state && !this.isSettled(state) ? [state] : [];
    });
  }

  // Новые связи itemId → after не замыкают круг: ни одна предшественница не ждёт саму задачу.
  // graph — связи открытых задач проекта
  public closesCycle(itemId: string, after: string[], graph: Map<string, string[]>): boolean {
    const seen = new Set<string>();
    const stack = [...after];
    while (stack.length > 0) {
      const id = stack.pop();
      if (id === undefined || seen.has(id)) continue;
      if (id === itemId) return true;
      seen.add(id);
      stack.push(...(graph.get(id) ?? []));
    }
    return false;
  }

  private isSettled(state: ItemState): boolean {
    return (
      state.status === 'done' &&
      state.merge !== 'pending' &&
      state.merge !== 'failed' &&
      state.check !== 'pending'
    );
  }
}
