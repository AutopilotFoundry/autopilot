import type { ProjectAnalytics, PromptStats } from '@shared/api';
import { DEFAULT_MEMORY } from '@shared/project-config';

import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { IterationRepositoryPort } from '../../iteration';
import type { LoopFilesPort, MemoryKey, ProjectService } from '../../project';
import type { AnalyticsBuilder } from '../domain/analytics-builder';
import type { MemoryRotationPolicy } from '../domain/memory-rotation.policy';

// Примерно столько символов русского текста приходится на токен: оценка для подсветки, не для счёта денег
const CHARS_PER_TOKEN = 3.2;

// Порог «тяжёлого» файла: агент читает его каждую итерацию (бэклог, причины откатов, промпт)
// или может читать целиком (решения, разборы)
const HEAVY_TOKENS: Record<string, number> = {
  prompt: 6000,
  backlog: 4000,
  failures: 3000,
};

// Оценка токенов по числу символов текста
export function estimateTokens(chars: number): number {
  return Math.round(chars / CHARS_PER_TOKEN);
}

// Аналитика и гигиена памяти цикла: размер того, что агент читает, и ротация разросшихся журналов в архив
export class InsightsService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly iterations: IterationRepositoryPort,
    private readonly files: LoopFilesPort,
    private readonly analyticsBuilder: AnalyticsBuilder,
    private readonly rotation: MemoryRotationPolicy,
    private readonly clock: Clock,
  ) {}

  public async analytics(projectId: string, days: number): Promise<ProjectAnalytics> {
    const project = await this.projects.get(projectId);
    const to = this.clock.now();
    const from = new Date(to.getTime() - days * 86_400_000);
    const records = await this.iterations.between(project.id, from.toISOString(), to.toISOString());
    return this.analyticsBuilder.build(
      records.map(entry => entry.record),
      days,
    );
  }

  public async promptStats(projectId: string): Promise<PromptStats> {
    const keys = ['prompt', 'backlog', 'failures', 'decisions', 'analysis'] as const;
    const [project, ...contents] = await Promise.all([
      this.projects.get(projectId),
      ...keys.map(key => this.projects.readFile(projectId, key)),
    ]);
    // Порог памяти цикла — из настроек проекта, тот же, по которому она уходит в архив
    // 0 — ротация выключена, подсветка всё равно предупреждает с обычного порога
    const memoryLimit = project.maybeConfig?.memory.compactTokens || DEFAULT_MEMORY.compactTokens;
    const files = keys.map((key, index) => {
      const text = contents[index]?.content ?? '';
      const tokens = estimateTokens(text.length);
      const limit = key === 'decisions' || key === 'analysis' ? memoryLimit : HEAVY_TOKENS[key];
      return {
        key,
        chars: text.length,
        tokens,
        heavy: tokens > (limit ?? Number.MAX_SAFE_INTEGER),
      };
    });
    return { promptTokens: files.find(file => file.key === 'prompt')?.tokens ?? 0, files };
  }

  // Ротация журнала памяти: старшие записи переносятся в архив .autopilot/archive без модели и без потерь,
  // в файле остаются свежие — до доли порога. Агент ищет по архиву поиском, когда задача касается старого
  public async rotate(
    projectId: string,
    key: MemoryKey,
  ): Promise<{ before: number; after: number; archive: string }> {
    const project = await this.projects.get(projectId);
    const current = await this.files.read(project, key);
    const limit = project.maybeConfig?.memory.compactTokens || DEFAULT_MEMORY.compactTokens;
    const keep = this.rotation.keepChars(Math.round(limit * CHARS_PER_TOKEN));
    const cut = this.rotation.cut(current.content, keep);
    if (cut === 0)
      throw new DomainError(
        'rotate-small',
        'Переносить в архив нечего: в файле только свежие записи',
      );
    if (!(await this.files.rotate(project, key, current.content, cut)))
      throw new DomainError(
        'file-changed',
        'Файл переписан, пока шёл перенос: архив не тронут, перенос повторится после следующей итерации',
      );
    const after = (await this.files.read(project, key)).content.length;
    return { before: current.content.length, after, archive: this.files.archivePath(project, key) };
  }
}
