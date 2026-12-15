import { z } from 'zod';

import { cappedList, clippedText } from '@shared/agent-output';
import type { IterationRecord } from '@shared/loop';
import { REVIEW_SEVERITIES, REVIEW_TAG, reviewerQueue } from '@shared/project-config';
import type {
  AgentSetup,
  CodeReviewSettings,
  ModelProfiles,
  ProjectConfig,
  ReviewSeverity,
  TagModel,
} from '@shared/project-config';
import type { TaskDraft } from '@shared/tasks';

// Больше коммитов ревьюер за одну сессию не разберёт толком: берутся самые свежие
const MAX_COMMITS = 60;
export const SEVERITY_LABELS: Record<ReviewSeverity, string> = {
  critical: 'критично',
  major: 'важно',
  minor: 'мелочь',
};

const findingSchema = z.object({
  severity: z.enum(REVIEW_SEVERITIES),
  title: clippedText(300).pipe(z.string().min(1)),
  details: clippedText(4000).default(''),
  files: cappedList(z.string().trim().min(1), 20).default([]),
});
const findingsSchema = z.object({ findings: cappedList(findingSchema, 50) });
export type ReviewFinding = z.infer<typeof findingSchema>;

// Что ревьюер смотрит в одном репозитории: коммиты после base или, без base, весь репозиторий
export interface RepoReviewRange {
  name: string;
  dir: string;
  base: string | null;
  // Откуда считаются новые коммиты: «после прошлого ревью», «от ответвления от main»
  baseLabel: string;
  commits: { sha: string; subject: string }[];
  truncated: boolean;
}

// Независимое ревью кода цикла: когда пора, кто ревьюер, что ему показать и как его находки становятся задачами
export class CodeReviewPolicy {
  // Итераций с коммитами после прошлого ревью (от новых к старым): по ним решается, пора ли автоматическое ревью
  public iterationsSinceReview(recent: IterationRecord[]): number {
    let count = 0;
    for (const record of recent) {
      if (record.kind === 'review') break;
      if (record.outcome === 'committed' && record.commits.length > 0) count += 1;
    }
    return count;
  }

  public isDue(settings: CodeReviewSettings, recent: IterationRecord[]): boolean {
    return settings.enabled && this.iterationsSinceReview(recent) >= settings.everyIterations;
  }

  // Очередь сессии ревью: каждый агент с моделью ревью на всех профилях. models — модели роли (по умолчанию «Ревью
  // кода»; у техревью задачи свои)
  public reviewers(config: ProjectConfig, models: TagModel[] = config.review.models): AgentSetup[] {
    return reviewerQueue(config, models).map(({ setup, model, effort }) => {
      const profile = { model, effort };
      const models: ModelProfiles = {
        task: profile,
        simple: profile,
        hard: profile,
        plan: profile,
        fix: profile,
        summary: profile,
      };
      return { ...setup, models };
    });
  }

  public maxCommits(): number {
    return MAX_COMMITS;
  }

  public prompt(input: {
    projectName: string;
    ranges: RepoReviewRange[];
    settings: CodeReviewSettings;
    findingsPath: string;
    goals: string;
    // Ревью сданной возможности: какая возможность и что проверить в повторном круге; пусто — обычное ревью
    focus: string;
  }): string {
    const sections = input.ranges
      .map(range => {
        if (range.base === null)
          return `### ${range.name} (${range.dir}) — весь репозиторий\nИзучи архитектуру, ключевые модули и самые рискованные места (данные, безопасность, конкурентность, границы между репозиториями).`;
        if (range.commits.length === 0)
          return `### ${range.name} (${range.dir}) — новых коммитов нет ${range.baseLabel}, пропусти`;
        const list = range.commits
          .map(commit => `- ${commit.sha.slice(0, 10)} ${commit.subject}`)
          .join('\n');
        return `### ${range.name} (${range.dir}) — ${range.commits.length} новых коммитов ${range.baseLabel}${range.truncated ? ` (показаны последние ${MAX_COMMITS}; весь диапазон — \`git log ${range.base.slice(0, 10)}..HEAD\`)` : ''}\n${list}\nОбщий дифф: \`git diff ${range.base.slice(0, 10)}..HEAD\`.`;
      })
      .join('\n\n');
    return `Ты независимый ревьюер кода проекта «${input.projectName}». Код писал автономный агент без присмотра человека;
твоя задача — не пропустить в проект плохую работу. Никого не спрашивай.

Что ревьюить:
${sections}
${input.focus ? `\n${input.focus}\n` : ''}
Планка качества проекта:
${input.goals || 'production-уровень: корректность, безопасность, без костылей'}

Как ревьюить:
1. Смотри изменения (\`git diff --stat\`, затем дифф по файлам кусками) и окружающий код, чтобы понять контекст.
   Прочитай CLAUDE.md или AGENTS.md затронутых репозиториев: конвенции проекта — тоже критерий.
2. Ищи настоящие дефекты: ошибки логики и граничные случаи, гонки, потерю данных, дыры безопасности, сломанные контракты
   между репозиториями, костыли и заглушки, подавленные ошибки, нарушение архитектуры и конвенций, недоделанные задачи,
   выданные за сделанные. Стиль и вкусовщину не пиши.
3. Каждую находку проверь по коду: в отчёт попадает только то, что подтверждено, с файлами и строками.
   critical — ломает работу, данные или безопасность; major — дефект или явное нарушение планки; minor — мелкое улучшение.
${input.settings.rules.trim() ? `\nПравила человека для ревью:\n${input.settings.rules.trim()}\n` : ''}
Код не правь, не коммить, не меняй бэклог и файлы цикла: любая правка будет откатена. Единственное, что ты пишешь, —
файл ${input.findingsPath} с JSON такого вида (пустой список, если замечаний нет):
{"findings":[{"severity":"major","title":"Коротко, что не так и где","details":"Почему это дефект и как исправить","files":["repo/path/file.ts:42"]}]}
`;
  }

  // null — ревьюер не оставил разборчивого отчёта
  public parse(text: string): ReviewFinding[] | null {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }
    const parsed = findingsSchema.safeParse(json);
    return parsed.success ? parsed.data.findings : null;
  }

  public relevant(findings: ReviewFinding[], minSeverity: ReviewSeverity): ReviewFinding[] {
    const rank = (severity: ReviewSeverity): number => REVIEW_SEVERITIES.indexOf(severity);
    return findings
      .filter(finding => rank(finding.severity) <= rank(minSeverity))
      .sort((a, b) => rank(a.severity) - rank(b.severity));
  }

  // Задача бэклога, под которой встают находки ревью: метка [review], приёмка ей не нужна
  public item(title: string): TaskDraft {
    return { title: `Исправления: ${title.toLowerCase()}`, body: '', tags: [REVIEW_TAG] };
  }

  // Подзадача из находки: важность в названии, подробности и файлы телом
  public subtask(finding: ReviewFinding): TaskDraft {
    const lines = [
      ...(finding.details ? finding.details.split('\n') : []),
      ...(finding.files.length > 0 ? [`Файлы: ${finding.files.join(', ')}`] : []),
    ];
    return {
      title: `Исправь (${SEVERITY_LABELS[finding.severity]}): ${finding.title}`.slice(0, 500),
      body: lines
        .map(line => line.trim())
        .filter(Boolean)
        .join('\n')
        .slice(0, 8000),
      tags: [],
    };
  }
}
