import type { LoopEvent } from '@shared/loop';

// События цикла для окна, трея и CLI. Шина в памяти процесса: подписчики живут столько же, сколько приложение
export class EventBus {
  private readonly listeners = new Set<(event: LoopEvent) => void>();

  public publish(event: LoopEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  public subscribe(listener: (event: LoopEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
