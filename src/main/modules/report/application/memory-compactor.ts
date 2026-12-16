import type { LoopEvent } from '@shared/loop';

import type { Clock } from '../../../shared/clock';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import { MEMORY_KEYS } from '../../project';
import type { LoopFilesPort, ProjectService } from '../../project';

import type { InsightsService } from './insights.service';
import { estimateTokens } from './insights.service';

// Ротация памяти цикла: после каждой законченной итерации разросшийся decisions.md или analysis.md отдаёт старшие
// записи в архив. Без модели и без потерь; дописанное агентом за время переноса остаётся в файле
export class MemoryCompactor {
  private readonly busy = new Set<string>();
  private unsubscribe: (() => void) | null = null;

  public constructor(
    private readonly projects: ProjectService,
    private readonly files: LoopFilesPort,
    private readonly insights: InsightsService,
    private readonly bus: EventBus,
    private readonly clock: Clock,
  ) {}

  public start(): void {
    this.unsubscribe = this.bus.subscribe(event => this.onEvent(event));
  }

  public stop(): void {
    this.unsubscribe?.();
  }

  private onEvent(event: LoopEvent): void {
    if (event.type !== 'iteration' || event.iteration.outcome === 'running') return;
    const projectId = event.iteration.projectId;
    if (this.busy.has(projectId)) return;
    this.busy.add(projectId);
    void this.check(projectId)
      .catch((error: unknown) =>
        console.warn('[memory]', error instanceof Error ? error.message : error),
      )
      .finally(() => this.busy.delete(projectId));
  }

  private async check(projectId: string): Promise<void> {
    const project = await this.projects.get(projectId);
    const limit = project.maybeConfig?.memory.compactTokens ?? 0;
    if (limit === 0) return;
    for (const key of MEMORY_KEYS) {
      const tokens = estimateTokens((await this.projects.readFile(projectId, key)).content.length);
      if (tokens <= limit) continue;
      try {
        const result = await this.insights.rotate(projectId, key);
        await this.log(
          projectId,
          'info',
          t('report:memory.rotated', {
            key,
            after: estimateTokens(result.after),
            before: tokens,
          }),
        );
        this.bus.publish({ type: 'files', projectId, keys: [key] });
      } catch (error) {
        await this.log(
          projectId,
          'warn',
          t('report:memory.failed', {
            key,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }
  }

  private async log(projectId: string, level: 'info' | 'warn', text: string): Promise<void> {
    const line = { at: this.clock.now().toISOString(), level, text };
    await this.files.appendLog(await this.projects.get(projectId), line);
    this.bus.publish({ type: 'log', projectId, line });
  }
}
