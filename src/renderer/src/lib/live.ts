import { useSyncExternalStore } from 'react';

import type { AgentEvent } from '@shared/loop';

const MAX_EVENTS = 1500;

// Живой поток событий агента по итерациям: держится в памяти окна, история читается из лога по запросу
class LiveAgentStore {
  private readonly events = new Map<string, AgentEvent[]>();
  private readonly listeners = new Set<() => void>();
  private readonly empty: AgentEvent[] = [];

  public push(iterationId: string, event: AgentEvent): void {
    const current = this.events.get(iterationId) ?? [];
    const next =
      current.length >= MAX_EVENTS
        ? [...current.slice(-MAX_EVENTS + 1), event]
        : [...current, event];
    this.events.set(iterationId, next);
    for (const listener of this.listeners) listener();
  }

  public get(iterationId: string | null): AgentEvent[] {
    return iterationId ? (this.events.get(iterationId) ?? this.empty) : this.empty;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export const liveAgent = new LiveAgentStore();

export function useLiveAgentEvents(iterationId: string | null): AgentEvent[] {
  return useSyncExternalStore(liveAgent.subscribe, () => liveAgent.get(iterationId));
}
