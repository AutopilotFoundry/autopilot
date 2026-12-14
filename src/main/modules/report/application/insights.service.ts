import { join } from 'node:path';

import type { ProjectAnalytics, PromptStats } from '@shared/api';
import { DEFAULT_MEMORY } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

import { writeFileAtomic } from '../../../platform/files/atomic-write';
import type { Clock } from '../../../shared/clock';
import { DomainError } from '../../../shared/domain-error';
import type { IterationRepositoryPort } from '../../iteration';
import type { AgentCompletionService } from '../../loop';
import type { ProjectService } from '../../project';
import type { AnalyticsBuilder } from '../domain/analytics-builder';
import type { MemoryCompactionPolicy } from '../domain/memory-compaction.policy';

// Примерно столько символов русского текста приходится на токен: оценка для подсветки, не для счёта денег
const CHARS_PER_TOKEN = 3.2;

// Порог «тяжёлого» файла: агент читает его каждую итерацию (бэклог, причины откатов, промпт)
// или может читать целиком (решения, разборы)
const HEAVY_TOKENS: Record<string, number> = {
  prompt: 6000,
  backlog: 4000,
  failures: 3000,
};

export const MEMORY_KEYS = ['decisions', 'analysis'] as const;

// Сжатый файл занимает эту долю порога: запас на дописывание до следующего сжатия
const COMPACT_TARGET_SHARE = 0.6;
const MIN_COMPACT_CHARS = 2000;
const MIN_HEAD_CHARS = 800;
// Ответ длиннее этой доли сжимаемой части — модель не сжала, а пересказала
const MAX_KEPT_SHARE = 0.9;
// Большой файл модель переписывает минутами: свой срок и потолок расхода
const COMPACT_TIMEOUT_MS = 600_000;
const COMPACT_BUDGET_USD = 1;
const COMPACT_PASSES = 3;
// Проход, оставивший больше этой доли текста, последний: дальше модель не сожмёт
const PASS_MIN_GAIN = 0.9;
// Ответ в пределах этого запаса над целью принимается
const BUDGET_SLACK = 1.15;

// Оценка токенов по числу символов текста
export function estimateTokens(chars: number): number {
  return Math.round(chars / CHARS_PER_TOKEN);
}

// Аналитика и гигиена памяти цикла: размер того, что агент читает, и сжатие раздувшихся файлов дешёвой моделью
export class InsightsService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly iterations: IterationRepositoryPort,
    private readonly completions: AgentCompletionService,
    private readonly analyticsBuilder: AnalyticsBuilder,
    private readonly compactionPolicy: MemoryCompactionPolicy,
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
    // Порог памяти цикла — из настроек проекта, тот же, по которому она сжимается сама
    // 0 — автосжатие выключено, подсветка всё равно предупреждает с обычного порога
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

  // Сжатие файла памяти моделью профиля «Отчёт» до цели — доли порога автосжатия, чтобы файл не возвращался за порог
  // через пару итераций. Свежий хвост остаётся дословно: агент опирается на последние записи. Оригинал сохраняется
  // в logs; дописанное агентом, пока модель думала, присоединяется к сжатому тексту, а не теряется
  public async compact(
    projectId: string,
    key: 'decisions' | 'analysis',
  ): Promise<{ before: number; after: number; backup: string }> {
    const project = await this.projects.get(projectId);
    const current = await this.projects.readFile(projectId, key);
    const original = current.content;
    if (original.trim().length < MIN_COMPACT_CHARS)
      throw new DomainError('compact-small', 'Файл и так короткий: сжимать нечего');
    const limit = project.maybeConfig?.memory.compactTokens || DEFAULT_MEMORY.compactTokens;
    const targetChars = Math.round(limit * COMPACT_TARGET_SHARE * CHARS_PER_TOKEN);
    const { head, tail } = this.compactionPolicy.split(original, targetChars);
    const headBudget = Math.max(targetChars - tail.length, MIN_HEAD_CHARS);
    const backup = join(
      project.logsDir,
      `${key}-${this.clock.now().toISOString().replace(/[:.]/g, '-')}.md`,
    );
    await writeFileAtomic(backup, original);
    const compacted = await this.compactPasses(
      project.config,
      project.rootDir,
      key,
      head,
      headBudget,
    );
    if (compacted.length < MIN_HEAD_CHARS / 2 || compacted.length >= head.length * MAX_KEPT_SHARE)
      throw new DomainError(
        'compact-failed',
        `Модель почти не сжала файл (${head.length} → ${compacted.length} симв.): оригинал не тронут`,
      );
    const next = `${compacted}\n\n${tail}`.trimEnd() + '\n';
    const fresh = await this.projects.readFile(projectId, key);
    // Агент дописал файл за время сжатия: дописанное идёт после сжатого; переписанный иначе файл не трогаем
    if (!fresh.content.startsWith(original))
      throw new DomainError(
        'file-changed',
        'Файл переписан, пока модель его сжимала: сжатие повторится после следующей итерации',
      );
    const merged = next + fresh.content.slice(original.length);
    await this.projects.writeFile(projectId, key, merged, fresh.mtimeMs);
    return { before: original.length, after: merged.length, backup };
  }

  // Дешёвая модель с одного раза предел соблюдает плохо: ответ сжимается снова, пока не уложится в цель
  // или очередной проход почти ничего не даст
  private async compactPasses(
    config: ProjectConfig,
    cwd: string,
    key: 'decisions' | 'analysis',
    head: string,
    budget: number,
  ): Promise<string> {
    let text = head;
    for (let pass = 0; pass < COMPACT_PASSES; pass += 1) {
      const result = await this.completions.complete(config, 'summary', {
        cwd,
        timeoutMs: COMPACT_TIMEOUT_MS,
        maxBudgetUsd: COMPACT_BUDGET_USD,
        prompt: this.compactionPolicy.prompt(key, text, budget),
      });
      const next = this.compactionPolicy.clean(result.text);
      if (next.length < MIN_HEAD_CHARS / 2) return text;
      const gained = next.length < text.length * PASS_MIN_GAIN;
      if (next.length < text.length) text = next;
      if (text.length <= budget * BUDGET_SLACK || !gained) return text;
    }
    return text;
  }
}
