import type { SlotEnvironmentView, SlotPortLease } from '@shared/loop';

import type { EventBus } from '../../../../shared/event-bus';
import type { Project, SlotProject } from '../../../project';

import type { WorktreePool } from './worktree-pool';

interface Environment {
  slot: SlotProject;
  state: 'starting' | 'running' | 'stopping';
  // Поднял человек: конец запуска цикла окружение не гасит
  held: boolean;
  stopping: Promise<StopFailure | null> | null;
}

export interface StopFailure {
  code: number | null;
  output: string;
}

// Окружения слотов всех проектов: единственный владелец того, что поднято на копиях. Цикл поднимает окружение
// перед работой слота и гасит в конце запуска, человек — кнопкой в любой момент; оба идут сюда, поэтому окружение
// не поднимается дважды, а слот запуска остаётся на портах уже поднятого. Живёт в памяти процесса: выход из
// приложения гасит всё
export class SlotEnvironments {
  private readonly environments = new Map<string, Environment>();
  // Хвост вывода последней неудачной команды слота; новый подъём его стирает
  private readonly errors = new Map<string, string>();

  public constructor(
    private readonly pool: WorktreePool,
    private readonly bus: EventBus,
  ) {}

  // Порты окружения, поднятого на копии слота; null — не поднято
  public leases(projectId: string, lane: number): SlotPortLease[] | null {
    return this.environments.get(key(projectId, lane))?.slot.portLeases ?? null;
  }

  public isUp(projectId: string, lane: number): boolean {
    return this.environments.has(key(projectId, lane));
  }

  public isHeld(projectId: string, lane: number): boolean {
    return this.environments.get(key(projectId, lane))?.held ?? false;
  }

  // Поднять окружение командой из настроек. Уже поднятое не трогается, подъём человеком лишь оставляет его жить
  // после запуска. Сбой гасит наполовину поднятое, запоминает вывод и бросает ошибку дальше
  public async start(slot: SlotProject, held: boolean, signal: AbortSignal): Promise<void> {
    const id = key(slot.id, slot.slot);
    const current = this.environments.get(id);
    if (current) {
      if (held && !current.held) {
        current.held = true;
        this.publish(slot.id);
      }
      return;
    }
    const environment: Environment = { slot, state: 'starting', held, stopping: null };
    this.environments.set(id, environment);
    this.errors.delete(id);
    this.publish(slot.id);
    try {
      await this.pool.start(slot, signal);
      environment.state = 'running';
      this.publish(slot.id);
    } catch (error) {
      this.errors.set(id, error instanceof Error ? error.message : String(error));
      await this.shutdown(id, environment);
      throw error;
    }
  }

  // Погасить окружение слота своей командой и освободить его порты от оставшихся серверов. Гасящееся уже —
  // ждётся тот же останов. null — погасло или не было поднято; не бросает
  public stop(projectId: string, lane: number): Promise<StopFailure | null> {
    const id = key(projectId, lane);
    const environment = this.environments.get(id);
    if (!environment) return Promise.resolve(null);
    return this.shutdown(id, environment);
  }

  // Удаление копий и выход из приложения: всё поднятое на копиях проекта (или всех проектов) гасится
  public async stopAll(projectId: string | null = null): Promise<void> {
    const stops = [...this.environments.values()]
      .filter(environment => projectId === null || environment.slot.id === projectId)
      .map(environment => this.stop(environment.slot.id, environment.slot.slot));
    await Promise.all(stops);
  }

  // Слоты проекта по настройкам и те, у которых окружение ещё живёт после уменьшения их числа
  public async views(project: Project): Promise<SlotEnvironmentView[]> {
    const lanes = new Set<number>();
    for (let lane = 1; lane <= project.config.parallel.slots; lane += 1) lanes.add(lane);
    for (const environment of this.environments.values())
      if (environment.slot.id === project.id) lanes.add(environment.slot.slot);
    const sorted = [...lanes].sort((a, b) => a - b);
    const copies = await Promise.all(sorted.map(lane => this.pool.hasCopy(project.id, lane)));
    return sorted.map((lane, index) => {
      const environment = this.environments.get(key(project.id, lane));
      return {
        slot: lane,
        state: environment?.state ?? 'stopped',
        ports: environment?.slot.portLeases ?? [],
        held: environment?.held ?? false,
        copied: copies[index] ?? false,
        error: this.errors.get(key(project.id, lane)) ?? null,
      };
    });
  }

  // Копии слотов появились или удалены: окно перечитывает, на каких слотах окружение можно поднять
  public copiesChanged(projectId: string): void {
    this.publish(projectId);
  }

  private shutdown(id: string, environment: Environment): Promise<StopFailure | null> {
    if (environment.stopping) return environment.stopping;
    environment.state = 'stopping';
    this.publish(environment.slot.id);
    environment.stopping = this.pool
      .stop(environment.slot)
      .then(async failed => {
        await this.pool.freePorts(environment.slot);
        if (failed) this.errors.set(id, failed.output);
        return failed;
      })
      // Команда не запустилась вовсе (оболочка, права): окружение считается погасшим, причина — на карточке
      .catch((error: unknown): StopFailure => {
        const output = error instanceof Error ? error.message : String(error);
        this.errors.set(id, output);
        return { code: null, output };
      })
      .finally(() => {
        this.environments.delete(id);
        this.publish(environment.slot.id);
      });
    return environment.stopping;
  }

  private publish(projectId: string): void {
    this.bus.publish({ type: 'environments', projectId });
  }
}

function key(projectId: string, lane: number): string {
  return `${projectId}#${lane}`;
}
