import type { HumanCheckSettings } from '@shared/project-config';
import { CHECK_TAG } from '@shared/tasks';

// Проверка сделанной задачи человеком: какой задаче она нужна и держит ли непроверенная задача весь цикл
export class HumanCheckPolicy {
  public required(settings: HumanCheckSettings, tags: string[]): boolean {
    return settings.scope === 'all' || tags.includes(CHECK_TAG);
  }

  // Новой работы не брать: цикл в режиме остановки, и проверки ждёт хотя бы одна задача
  public holdsLoop(settings: HumanCheckSettings, awaiting: number): boolean {
    return settings.wait === 'loop' && awaiting > 0;
  }
}
