import { join } from 'node:path';

import type { ProjectAnalytics, PromptStats } from '@shared/api';

import { writeFileAtomic } from '../../../platform/files/atomic-write';
import { DomainError } from '../../../shared/domain-error';
import type { Clock } from '../../../shared/clock';
import type { IterationRepositoryPort } from '../../iteration';
import type { AgentRegistryPort } from '../../loop';
import type { ProjectService } from '../../project';
import type { AnalyticsBuilder } from '../domain/analytics-builder';

// Примерно столько символов русского текста приходится на токен: оценка для подсветки, не для счёта денег
const CHARS_PER_TOKEN = 3.2;

// Порог «тяжёлого» файла: агент читает его каждую итерацию (бэклог, причины откатов, промпт)
// или может читать целиком (решения, разборы)
const HEAVY_TOKENS: Record<string, number> = { prompt: 6000, backlog: 4000, failures: 3000, decisions: 15000, analysis: 15000 };

// Аналитика и гигиена памяти цикла: размер того, что агент читает, и сжатие раздувшихся файлов дешёвой моделью
export class InsightsService {
  public constructor(
    private readonly projects: ProjectService,
    private readonly iterations: IterationRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly analyticsBuilder: AnalyticsBuilder,
    private readonly clock: Clock,
  ) {}

  public async analytics(projectId: string, days: number): Promise<ProjectAnalytics> {
    const project = await this.projects.get(projectId);
    const to = this.clock.now();
    const from = new Date(to.getTime() - days * 86_400_000);
    const records = await this.iterations.between(project.id, from.toISOString(), to.toISOString());
    return this.analyticsBuilder.build(
      records.map((entry) => entry.record),
      days,
    );
  }

  public async promptStats(projectId: string): Promise<PromptStats> {
    const keys = ['prompt', 'backlog', 'failures', 'decisions', 'analysis'] as const;
    const contents = await Promise.all(keys.map((key) => this.projects.readFile(projectId, key)));
    const files = keys.map((key, index) => {
      const chars = contents[index]?.content.length ?? 0;
      const tokens = Math.round(chars / CHARS_PER_TOKEN);
      return { key, chars, tokens, heavy: tokens > (HEAVY_TOKENS[key] ?? Number.MAX_SAFE_INTEGER) };
    });
    return { promptTokens: files.find((file) => file.key === 'prompt')?.tokens ?? 0, files };
  }

  // Сжатие файла памяти моделью профиля «Отчёт». Оригинал сохраняется в logs; если агент дописал файл,
  // пока модель думала, запись отклоняется — ничего не теряется
  public async compact(projectId: string, key: 'decisions' | 'analysis'): Promise<{ before: number; after: number; backup: string }> {
    const project = await this.projects.get(projectId);
    const current = await this.projects.readFile(projectId, key);
    if (current.content.trim().length < 2000) throw new DomainError('compact-small', 'Файл и так короткий: сжимать нечего');
    const backup = join(project.logsDir, `${key}-${this.clock.now().toISOString().replace(/[:.]/g, '-')}.md`);
    await writeFileAtomic(backup, current.content);
    const profile = project.config.models.summary;
    const result = await this.agents.runnerFor(project.config.agent).complete({
      model: profile.model,
      effort: profile.effort,
      cwd: project.rootDir,
      prompt: `Ниже файл памяти автономного цикла разработки (${key === 'decisions' ? 'принятые решения' : 'разборы механик и обоснования задач'}).
Сожми его: убери повторы, устаревшее и пересказ кода, объедини близкие записи. Сохрани каждое действующее решение, число,
имя файла, ссылку и причину — следующие сессии агента опираются на них. Ответь только новым текстом файла в Markdown,
без вступления.

${current.content}`,
    });
    const text = result.text.trim();
    if (text.length < 200 || text.length >= current.content.length) {
      throw new DomainError('compact-failed', 'Модель не сжала файл: оригинал не тронут');
    }
    await this.projects.writeFile(projectId, key, `${text}\n`, current.mtimeMs);
    return { before: current.content.length, after: text.length, backup };
  }
}
