import { z } from 'zod';

import { cappedList, clippedText } from '@shared/agent-output';
import { contentScopePrompt, REVIEW_TAG } from '@shared/project-config';
import type {
  AcceptanceSettings,
  PmScope,
  PmStrictness,
  WorkflowSettings,
} from '@shared/project-config';
import type { BacklogItemRecord, Requirement, TaskDraft } from '@shared/tasks';

import { t } from '../../../../shared/i18n';

import { CHANGE_KINDS } from './branch.policy';
import { severityLabel } from './code-review.policy';
import type { ReviewFinding } from './code-review.policy';

// Сводка показывает все коммиты и файлы задачи: пропущенный в ней коммит продакт-менеджер не проверит. Предел —
// только от аномалий вроде тысяч сгенерированных файлов, и тогда сводка прямо говорит, как увидеть остальное
const DIGEST_LIMIT = 300;

// Код задачи в одном репозитории для продакт-менеджера: от какого коммита, коммиты и изменённые файлы
export interface RepoDigest {
  repo: string;
  from: string;
  commits: { sha: string; subject: string }[];
  files: { path: string; added: number; removed: number }[];
}

const gapSchema = z.object({
  title: clippedText(300).pipe(z.string().min(1)),
  details: clippedText(4000).default(''),
});
export type AcceptanceGap = z.infer<typeof gapSchema>;
const verdictSchema = z.object({
  accepted: z.boolean(),
  checked: clippedText(4000).default(''),
  missing: cappedList(gapSchema, 30).default([]),
});
export type AcceptanceVerdict = z.infer<typeof verdictSchema>;

const buildSpecSchema = z.object({
  decision: z.literal('build'),
  goal: clippedText(2000).pipe(z.string().min(1)),
  requirements: cappedList(clippedText(1000).pipe(z.string().min(1)), 40).pipe(
    z.array(z.string()).min(1),
  ),
  outOfScope: cappedList(clippedText(500).pipe(z.string().min(1)), 20).default([]),
  subtasks: cappedList(gapSchema, 20).default([]),
  // Имя ветки задачи, когда у проекта ветки по задачам; неразборчивое не мешает требованиям
  kind: z.enum(CHANGE_KINDS).optional().catch(undefined),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(48)
    .optional()
    .catch(undefined),
});
export type BuildSpec = z.infer<typeof buildSpecSchema>;
const specSchema = z.discriminatedUnion('decision', [
  buildSpecSchema,
  z.object({
    decision: z.literal('reject'),
    reason: clippedText(1000).pipe(z.string().min(1)),
  }),
]);
export type FeatureSpec = z.infer<typeof specSchema>;

// Следующий шаг приёмки после круга техревью или продакт-менеджера: вернуть подзадачами, отдать человеку или пропустить
export type GateStep =
  { kind: 'return'; gaps: AcceptanceGap[] } | { kind: 'block'; reason: string } | { kind: 'pass' };

interface ProjectBrief {
  projectName: string;
  idea: string;
  goals: string;
  workflow: WorkflowSettings;
  repos: string;
  // У проекта своя ветка на задачу: продакт-менеджер называет её
  taskBranches: boolean;
}

// Сколько символов заметки подзадачи видит продакт-менеджер: остальное он найдёт в коде
const NOTE_LIMIT = 600;

// Приёмка задачи бэклога в режиме complete. Продакт-менеджер до работы пишет требования и делит задачу на подзадачи,
// сверяя её с целью проекта; когда подзадачи закрыты, техревьюер смотрит только её код, затем продакт-менеджер
// решает по требованиям. У каждого свой лимит возвратов; исчерпан — задача уходит человеку
export class AcceptancePolicy {
  // Нужны ли задаче требования: продакт-менеджер включён, требований ещё нет, задачу вообще принимают
  public needsSpec(item: BacklogItemRecord, acceptance: AcceptanceSettings): boolean {
    return acceptance.pm.enabled && !item.specced && this.accepts(item);
  }

  // Исправления по ревью кода принимать не нужно: ревью их и завело
  public accepts(item: BacklogItemRecord): boolean {
    return !item.tags.includes(REVIEW_TAG);
  }

  // null — продакт-менеджер не оставил разборчивого вердикта
  public verdict(text: string): AcceptanceVerdict | null {
    const verdict = this.parse(text, verdictSchema);
    // Отказ без списка недостающего не даёт циклу, что делать: такой вердикт считается неразборчивым
    if (verdict && !verdict.accepted && verdict.missing.length === 0) return null;
    return verdict;
  }

  // null — продакт-менеджер не оставил разборчивых требований
  public spec(text: string): FeatureSpec | null {
    return this.parse(text, specSchema);
  }

  public requirements(spec: BuildSpec): Requirement[] {
    return spec.requirements.map((text, index) => ({ id: `R${index + 1}`, text }));
  }

  // Техревью: находки не ниже порога возвращаются, пока не исчерпан лимит. Исчерпан — решает продакт-менеджер,
  // если он есть (находки уходят ему), иначе задача отдаётся человеку
  public afterReview(
    relevant: ReviewFinding[],
    item: BacklogItemRecord,
    acceptance: AcceptanceSettings,
  ): GateStep {
    if (relevant.length === 0) return { kind: 'pass' };
    if (item.reviewReturns < acceptance.techReview.maxReturns)
      return { kind: 'return', gaps: relevant.map(finding => this.findingGap(finding)) };
    if (acceptance.pm.enabled) return { kind: 'pass' };
    return {
      kind: 'block',
      reason: t('acceptance:blockReview', {
        count: item.reviewReturns,
        titles: relevant.map(finding => finding.title).join('; '),
      }),
    };
  }

  public afterVerdict(
    verdict: AcceptanceVerdict,
    item: BacklogItemRecord,
    acceptance: AcceptanceSettings,
  ): GateStep {
    if (verdict.accepted) return { kind: 'pass' };
    if (item.pmReturns < acceptance.pm.maxReturns) return { kind: 'return', gaps: verdict.missing };
    return {
      kind: 'block',
      reason: t('acceptance:blockPm', {
        count: item.pmReturns,
        titles: verdict.missing.map(gap => gap.title).join('; '),
      }),
    };
  }

  // Продакт-менеджер не оставил решения: круг засчитывается, иначе приёмка крутилась бы бесконечно. Пока круги есть —
  // приёмка повторится; исчерпаны — задача уходит человеку
  public afterSilence(item: BacklogItemRecord, acceptance: AcceptanceSettings): GateStep {
    if (item.pmReturns < acceptance.pm.maxReturns) return { kind: 'return', gaps: [] };
    return {
      kind: 'block',
      reason: t('acceptance:blockSilence', { count: item.pmReturns }),
    };
  }

  // Подзадача из недостающего: возвраты с пометкой, откуда они
  // Решение человека ответом продакт-менеджера: засчитано — принято, возврат — его замечание подзадачей
  public humanVerdict(verdict: { pass: boolean; text: string }): string {
    const text = verdict.text.trim() || t('acceptance:humanReturn');
    const answer: AcceptanceVerdict = verdict.pass
      ? { accepted: true, checked: verdict.text.trim(), missing: [] }
      : {
          accepted: false,
          checked: '',
          missing: [{ title: (text.split('\n')[0] ?? text).slice(0, 300), details: text }],
        };
    return JSON.stringify(answer);
  }

  public subtask(gap: AcceptanceGap, from: 'pm' | 'review' | 'spec'): TaskDraft {
    const origin =
      from === 'spec'
        ? ''
        : from === 'review'
          ? t('acceptance:originReview')
          : t('acceptance:originPm');
    return { title: gap.title, body: `${origin}${gap.details}`.trim(), tags: [] };
  }

  public reviewFocus(item: BacklogItemRecord): string {
    const lines = [t('acceptance:reviewFocus', { title: item.title })];
    if (item.lastReturned.length > 0)
      lines.push(
        t('acceptance:reviewFocusRepeat', {
          titles: item.lastReturned.map(title => `- ${title}`).join('\n'),
        }),
      );
    return lines.join('\n');
  }

  public specPrompt(
    input: ProjectBrief & {
      item: BacklogItemRecord;
      nextItems: string[];
      specPath: string;
    },
  ): string {
    const { workflow, item } = input;
    const criteria = workflow.acceptance.pm.criteria.trim();
    const existing = item.subtasks.map(subtask => `- ${subtask.title}`).join('\n');
    return t('acceptance:spec.body', {
      project: input.projectName,
      task: `${item.title}${item.body ? `\n${item.body}` : ''}`,
      existing: existing ? t('acceptance:spec.existing', { list: existing }) : '',
      next:
        input.nextItems.length > 0
          ? t('acceptance:spec.next', {
              list: input.nextItems.map(title => `- ${title}`).join('\n'),
            })
          : '',
      idea: input.idea || t('acceptance:notDescribed'),
      goals: input.goals || t('acceptance:notDescribed'),
      criteria: criteria ? t('acceptance:spec.criteria', { criteria }) : '',
      layers: workflow.layers.map(layer => `- ${layer}`).join('\n'),
      content: contentScopePrompt(workflow.content),
      repos: input.repos,
      single: item.subtasks.length === 0 ? t('acceptance:spec.singleSession') : '',
      branch: input.taskBranches
        ? t('acceptance:spec.branch', { kinds: CHANGE_KINDS.join(', ') })
        : '',
      path: input.specPath,
      branchJson: input.taskBranches ? t('acceptance:spec.branchJson') : '',
    });
  }

  // Планирование продакт-менеджером, когда задачи ставит он: открытых задач нет, он заводит следующие по цели
  // проекта. rules — фокус, размер задач и команды бэклога, общие с планированием агента
  public planPrompt(
    input: ProjectBrief & { analysisPath: string; maxTasks: number; rules: string },
  ): string {
    const { workflow } = input;
    const criteria = workflow.acceptance.pm.criteria.trim();
    return t('acceptance:plan.body', {
      project: input.projectName,
      idea: input.idea || t('acceptance:notDescribed'),
      goals: input.goals || t('acceptance:notDescribed'),
      criteria: criteria ? t('acceptance:plan.criteria', { criteria }) : '',
      layers: workflow.layers.map(layer => `- ${layer}`).join('\n'),
      repos: input.repos,
      analysisPath: input.analysisPath,
      maxTasks: input.maxTasks,
      rules: input.rules,
    });
  }

  // Повторная сдача после возврата продакт-менеджера: он уже смотрел задачу и видит только новые коммиты
  public repeatRound(item: BacklogItemRecord): boolean {
    return item.pmReturns > 0 && Object.keys(item.accepted).length > 0;
  }

  public verdictPrompt(
    input: ProjectBrief & {
      item: BacklogItemRecord;
      findings: ReviewFinding[];
      // Проверка вживую: у сессии есть браузер; required — без живой проверки не принимать
      live: { browser: boolean; required: boolean };
      verdictPath: string;
      digest: RepoDigest[];
      repeat: boolean;
    },
  ): string {
    const { workflow, item, repeat, live } = input;
    const pm = workflow.acceptance.pm;
    const criteria = workflow.acceptance.pm.criteria.trim();
    const bases = Object.entries(item.bases);
    const requirements =
      item.requirements.length > 0
        ? t('acceptance:verdict.requirements', {
            list: item.requirements
              .map(requirement => `- ${requirement.id}. ${requirement.text}`)
              .join('\n'),
            outOfScope:
              item.outOfScope.length > 0
                ? t('acceptance:verdict.outOfScope', { list: item.outOfScope.join('; ') })
                : '',
            goal: item.goal,
          })
        : criteria
          ? t('acceptance:verdict.noRequirementsCriteria')
          : t('acceptance:verdict.noRequirements');
    // Что продакт-менеджер вернул в прошлый раз: подзадачи его последнего возврата (заводятся одной пачкой). lastReturned
    // мог перезаписать техревьюер, поэтому возвращённое берётся из подзадач
    const fromPm = item.subtasks.filter(subtask => subtask.origin === 'acceptance');
    const lastReturn = fromPm.reduce(
      (latest, subtask) => (subtask.createdAt > latest ? subtask.createdAt : latest),
      '',
    );
    const returned = fromPm.filter(subtask => subtask.createdAt === lastReturn);
    const done = (repeat ? returned : item.subtasks)
      .filter(subtask => subtask.status === 'done')
      .map(
        subtask =>
          `- ${subtask.title}${subtask.note ? ` — ${subtask.note.slice(0, NOTE_LIMIT)}` : ''}`,
      )
      .join('\n');
    const repeated = repeat
      ? t('acceptance:verdict.repeat', {
          list: returned.map(subtask => `- ${subtask.title}`).join('\n'),
        })
      : item.lastReturned.length > 0
        ? t('acceptance:verdict.reviewReturned', {
            list: item.lastReturned.map(title => `- ${title}`).join('\n'),
          })
        : '';
    const digest =
      input.digest.length > 0
        ? input.digest.map(entry => this.digestText(entry)).join('\n\n')
        : t('acceptance:verdict.noCommits');
    const findings =
      input.findings.length > 0
        ? t('acceptance:verdict.findings', {
            list: input.findings
              .map(
                finding =>
                  `- (${severityLabel(finding.severity)}) ${finding.title}${finding.files.length > 0 ? ` — ${finding.files.join(', ')}` : ''}`,
              )
              .join('\n'),
          })
        : '';
    return t('acceptance:verdict.body', {
      project: input.projectName,
      task: `${item.title}${item.body ? `\n${item.body}` : ''}`,
      requirements,
      doneTitle: repeat ? t('acceptance:verdict.doneAfterReturn') : t('acceptance:verdict.doneAll'),
      done: done || t('acceptance:verdict.noNotes'),
      repos: input.repos,
      digestScope: repeat
        ? t('acceptance:verdict.digestRepeat')
        : t('acceptance:verdict.digestTask'),
      digest,
      bases:
        bases.length > 0
          ? t('acceptance:verdict.bases', {
              bases: bases.map(([repo, sha]) => `${repo} ${sha.slice(0, 10)}`).join(', '),
            })
          : '',
      layers: workflow.layers.map(layer => `- ${layer}`).join('\n'),
      aspects:
        workflow.acceptance.pm.aspects.map(aspect => `- ${aspect}`).join('\n') ||
        t('acceptance:verdict.noAspects'),
      content: contentScopePrompt(workflow.content),
      goals: input.goals || t('acceptance:verdict.defaultGoals'),
      criteria: criteria ? t('acceptance:verdict.criteria', { criteria }) : '',
      repeated,
      findings,
      techStep: workflow.acceptance.techReview.enabled
        ? t('acceptance:verdict.techDone')
        : t('acceptance:verdict.techNone'),
      where: repeat
        ? t('acceptance:verdict.whereReturned')
        : item.requirements.length > 0
          ? t('acceptance:verdict.whereRequirement')
          : t('acceptance:verdict.whereLayer'),
      liveStep: this.liveStep(live),
      scopeStep: this.scopeStep(pm.scope, repeat),
      strictnessStep: this.strictnessStep(pm.strictness),
      requirementNumber:
        item.requirements.length > 0 ? t('acceptance:verdict.requirementNumber') : '',
      path: input.verdictPath,
    });
  }

  // Как проверять: вживую в браузере или по коду; при обязательной живой проверке без неё задача не принимается
  private liveStep(live: { browser: boolean; required: boolean }): string {
    if (live.required)
      return live.browser
        ? t('acceptance:live.requiredBrowser')
        : t('acceptance:live.requiredNoBrowser');
    return live.browser ? t('acceptance:live.browser') : t('acceptance:live.code');
  }

  // Охват приёмки: только сделанное в задаче или весь пользовательский сценарий возможности
  private scopeStep(scope: PmScope, repeat: boolean): string {
    if (scope === 'flow' && !repeat) return t('acceptance:scope.flow');
    return t('acceptance:scope.task');
  }

  private strictnessStep(strictness: PmStrictness): string {
    return strictness === 'blocking'
      ? t('acceptance:strictness.blocking')
      : t('acceptance:strictness.complete');
  }

  private digestText(entry: RepoDigest): string {
    const from = entry.from.slice(0, 10);
    const commits = entry.commits.slice(0, DIGEST_LIMIT);
    const files = entry.files.slice(0, DIGEST_LIMIT);
    const more = (total: number, shown: number, command: string): string =>
      total > shown ? t('acceptance:digest.more', { count: total - shown, command }) : '';
    return t('acceptance:digest.body', {
      repo: entry.repo,
      from,
      commits: commits.map(commit => `  ${commit.sha.slice(0, 10)} ${commit.subject}`).join('\n'),
      moreCommits: more(entry.commits.length, commits.length, `git log --oneline ${from}..HEAD`),
      files: files.map(file => `  ${file.path} +${file.added} −${file.removed}`).join('\n'),
      moreFiles: more(entry.files.length, files.length, `git diff --stat ${from}..HEAD`),
    });
  }

  private findingGap(finding: ReviewFinding): AcceptanceGap {
    const files =
      finding.files.length > 0
        ? t('acceptance:findingFiles', { files: finding.files.join(', ') })
        : '';
    return {
      title: t('acceptance:fixFinding', {
        severity: severityLabel(finding.severity),
        title: finding.title,
      }),
      details: `${finding.details}${files}`.trim(),
    };
  }

  private parse<T>(text: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | null {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }
    const parsed = schema.safeParse(json);
    return parsed.success ? parsed.data : null;
  }
}
