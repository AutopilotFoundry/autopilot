import { z } from 'zod';

import type { IterationCommit, IterationRecord } from '@shared/loop';
import { agentChain, REVIEW_SEVERITIES, REVIEW_TAG } from '@shared/project-config';
import type {
  AgentSetup,
  CodeReviewSettings,
  ModelProfiles,
  ProjectConfig,
  ReviewSeverity,
} from '@shared/project-config';

// Больше коммитов ревьюер за одну сессию не разберёт толком: берутся самые свежие
const MAX_COMMITS = 60;
const SEVERITY_LABELS: Record<ReviewSeverity, string> = {
  critical: 'критично',
  major: 'важно',
  minor: 'мелочь',
};

const findingSchema = z.object({
  severity: z.enum(REVIEW_SEVERITIES),
  title: z.string().trim().min(1).max(300),
  details: z.string().trim().max(4000).default(''),
  files: z.array(z.string().trim().min(1)).max(20).default([]),
});
const findingsSchema = z.object({ findings: z.array(findingSchema).max(50) });
export type ReviewFinding = z.infer<typeof findingSchema>;

export interface ReviewScope {
  commits: (IterationCommit & { iteration: number; task: string | null })[];
  // Итераций с коммитами с прошлого ревью
  iterations: number;
}

// Независимое ревью кода цикла: когда пора, кто ревьюер, что ему показать и как его находки становятся задачами
export class CodeReviewPolicy {
  // Итерации от новых к старым до прошлого ревью: их коммиты и есть непросмотренная работа
  public scope(recent: IterationRecord[]): ReviewScope {
    const commits: ReviewScope['commits'] = [];
    let iterations = 0;
    for (const record of recent) {
      if (record.kind === 'review') break;
      if (record.outcome !== 'committed' || record.commits.length === 0) continue;
      iterations += 1;
      for (const commit of record.commits)
        commits.push({ ...commit, iteration: record.number, task: record.task });
    }
    return { commits: commits.slice(0, MAX_COMMITS), iterations };
  }

  public isDue(settings: CodeReviewSettings, scope: ReviewScope): boolean {
    return settings.enabled && scope.iterations >= settings.everyIterations;
  }

  // Ревьюер с одной моделью на все профили. auto — первый агент очереди другого провайдера, чем основной:
  // чужая модель не повторяет слепые пятна автора; без такого — основной агент
  public reviewer(config: ProjectConfig): AgentSetup {
    const chain = agentChain(config);
    const settings = config.review;
    const primary = chain[0];
    if (!primary) throw new Error('В очереди нет агентов');
    const chosen =
      settings.reviewer === 'auto'
        ? (chain.find(setup => setup.provider !== primary.provider) ?? primary)
        : (chain[settings.reviewer] ?? primary);
    const model = settings.model || chosen.models.plan.model;
    const profile = { model, effort: settings.effort };
    const models: ModelProfiles = {
      task: profile,
      simple: profile,
      plan: profile,
      fix: profile,
      summary: profile,
    };
    return { ...chosen, models };
  }

  public prompt(input: {
    projectName: string;
    scope: ReviewScope;
    settings: CodeReviewSettings;
    repos: { name: string; dir: string }[];
    findingsPath: string;
    goals: string;
  }): string {
    const commits = input.scope.commits
      .map(
        commit =>
          `- ${commit.repo} ${commit.sha.slice(0, 10)} — ${commit.subject} (итерация ${commit.iteration}${commit.task ? `: ${commit.task}` : ''})`,
      )
      .join('\n');
    const repos = input.repos.map(repo => `- ${repo.name}: ${repo.dir}`).join('\n');
    return `Ты независимый ревьюер кода проекта «${input.projectName}». Код писал автономный агент без присмотра человека;
твоя задача — не пропустить в проект плохую работу. Никого не спрашивай.

Репозитории:
${repos}

Коммиты на ревью (от новых к старым):
${commits || '- коммитов нет: просмотри последние изменения веток'}

Планка качества проекта:
${input.goals || 'production-уровень: корректность, безопасность, без костылей'}

Как ревьюить:
1. Смотри каждый коммит (\`git show --stat\`, затем \`git show <sha> -- <файл>\` кусками) и окружающий код, чтобы понять контекст.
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

  // Задача бэклога из находки: метка [review], важность в названии, подробности и файлы телом задачи
  public task(finding: ReviewFinding): { title: string; body: string; tags: string[] } {
    const lines = [
      ...(finding.details ? finding.details.split('\n') : []),
      ...(finding.files.length > 0 ? [`Файлы: ${finding.files.join(', ')}`] : []),
    ];
    return {
      title: `Исправь по ревью (${SEVERITY_LABELS[finding.severity]}): ${finding.title}`,
      body: lines
        .map(line => line.trim())
        .filter(Boolean)
        .join('\n'),
      tags: [REVIEW_TAG],
    };
  }
}
