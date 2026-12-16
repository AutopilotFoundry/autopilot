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

import { t } from '../../../../shared/i18n';

// Больше коммитов ревьюер за одну сессию не разберёт толком: берутся самые свежие
const MAX_COMMITS = 60;
export function severityLabel(severity: ReviewSeverity): string {
  return t(`review:severity.${severity}`);
}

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
        if (range.base === null) return t('review:whole', { name: range.name, dir: range.dir });
        if (range.commits.length === 0)
          return t('review:empty', { name: range.name, dir: range.dir, base: range.baseLabel });
        const list = range.commits
          .map(commit => `- ${commit.sha.slice(0, 10)} ${commit.subject}`)
          .join('\n');
        const from = range.base.slice(0, 10);
        return t('review:range', {
          name: range.name,
          dir: range.dir,
          count: range.commits.length,
          base: range.baseLabel,
          truncated: range.truncated ? t('review:truncated', { max: MAX_COMMITS, from }) : '',
          list,
          from,
        });
      })
      .join('\n\n');
    return t('review:body', {
      project: input.projectName,
      sections,
      focus: input.focus ? `\n${input.focus}\n` : '',
      goals: input.goals || t('review:defaultGoals'),
      rules: input.settings.rules.trim()
        ? t('review:rules', { rules: input.settings.rules.trim() })
        : '',
      path: input.findingsPath,
    });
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

  // Решение человека по ревью: засчитано — находок нет, возврат — одна важнейшая находка с его замечанием
  public humanFindings(verdict: { pass: boolean; text: string }): ReviewFinding[] {
    if (verdict.pass) return [];
    const text = verdict.text.trim() || t('review:humanReturn');
    return [
      {
        severity: 'critical',
        title: (text.split('\n')[0] ?? text).slice(0, 300),
        details: text.slice(0, 4000),
        files: [],
      },
    ];
  }

  public relevant(findings: ReviewFinding[], minSeverity: ReviewSeverity): ReviewFinding[] {
    const rank = (severity: ReviewSeverity): number => REVIEW_SEVERITIES.indexOf(severity);
    return findings
      .filter(finding => rank(finding.severity) <= rank(minSeverity))
      .sort((a, b) => rank(a.severity) - rank(b.severity));
  }

  // Задача бэклога, под которой встают находки ревью: метка [review], приёмка ей не нужна
  public item(title: string): TaskDraft {
    return {
      title: t('review:itemTitle', { title: title.toLowerCase() }),
      body: '',
      tags: [REVIEW_TAG],
    };
  }

  // Подзадача из находки: важность в названии, подробности и файлы телом
  public subtask(finding: ReviewFinding): TaskDraft {
    const lines = [
      ...(finding.details ? finding.details.split('\n') : []),
      ...(finding.files.length > 0 ? [t('review:files', { files: finding.files.join(', ') })] : []),
    ];
    return {
      title: t('review:fix', {
        severity: severityLabel(finding.severity),
        title: finding.title,
      }).slice(0, 500),
      body: lines
        .map(line => line.trim())
        .filter(Boolean)
        .join('\n')
        .slice(0, 8000),
      tags: [],
    };
  }
}
