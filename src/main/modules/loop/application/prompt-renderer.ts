import { relative } from 'node:path';

import {
  acceptanceActive,
  contentScopePrompt,
  effectiveTagRules,
  focusPrompt,
  TASK_FOCUS_KINDS,
  taskAuthor,
} from '@shared/project-config';
import type {
  Check,
  DocsSettings,
  ModelProfileKey,
  ProjectConfig,
  ProtectedPath,
  SessionSubagent,
  TagRule,
  TaskFocusKind,
  WorkflowSettings,
} from '@shared/project-config';
import { NO_BROWSER_TAG } from '@shared/tasks';

import { t } from '../../../shared/i18n';
import type { Project } from '../../project';
import type { ContentBriefPolicy } from '../domain/polices/content-brief.policy';
import type { DocsChange } from '../domain/polices/docs-upkeep.policy';

// Что зашло по просмотрам у видео-проекта: короткая строка для планирования, пусто — статистики нет
export interface ContentStatsSource {
  summary(projectId: string): string;
}

// Подстановки в промптах: {{loopDir}}, {{workDir}}, {{repos}}, {{checks}}, {{idea}}, {{goals}}, {{name}}, {{docs}},
// у видео-проекта ещё {{content}}
export class PromptRenderer {
  public constructor(
    private readonly brief: ContentBriefPolicy,
    private readonly stats: ContentStatsSource,
  ) {}

  public render(template: string, project: Project): string {
    const config = project.config;
    const values: Record<string, string> = {
      name: config.name,
      loopDir: project.loopDir,
      workDir: project.workDir,
      repos: this.repos(project, config),
      checks: this.checks(config),
      idea: config.idea.trim() || t('prompts:values.noIdea'),
      goals: config.goals.trim() || t('prompts:values.noGoals'),
      docs: config.docs.files.join(', '),
      content: config.content
        ? this.brief.brief(config.content, this.stats.summary(project.id))
        : '',
    };
    // Встроенные подстановки важнее своих: {{repos}} всегда означает список репозиториев проекта
    const all: Record<string, string> = { ...config.variables, ...values };
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => all[key] ?? match);
  }

  private repos(project: Project, config: ProjectConfig): string {
    return config.repos
      .map(repo => {
        const path = relative(project.workDir, project.repoDir(repo)) || '.';
        return `- ${repo.name} (${repo.kind === 'lib' ? t('prompts:values.lib') : t('prompts:values.app')}): ${path}`;
      })
      .join('\n');
  }

  private checks(config: ProjectConfig): string {
    return config.repos
      .filter(repo => repo.checks.length > 0)
      .map(repo => `- ${repo.name}: ${repo.checks.map(check => this.describe(check)).join('; ')}`)
      .join('\n');
  }

  private describe(check: Check): string {
    switch (check.kind) {
      case 'command':
        return `\`${check.command}\``;
      case 'ratchet':
        return t('prompts:values.ratchet', { command: check.command, pattern: check.countPattern });
      case 'progressive':
        return t('prompts:values.progressive', { command: check.fullCommand });
      case 'video':
        return t('prompts:values.video', { command: check.render });
    }
  }
}

export function planOnlyAddendum(): string {
  return t('prompts:planOnly');
}

// Сверка документации — своя итерация раз в несколько задач: агент сверяет документы проекта с кодом, изменённым
// после прошлой сверки, чтобы следующие сессии и другие агенты начинали с верной картины. В репозиториях, где документ
// в .gitignore, он локальный: правится без коммита. localFiles — такие файлы по репозиториям
export function docsUpkeepPrompt(input: {
  projectName: string;
  docs: DocsSettings;
  repos: string;
  changes: DocsChange[];
  localFiles: { repo: string; file: string }[];
}): string {
  const { docs } = input;
  const [primary = 'CLAUDE.md'] = docs.files;
  const list = docs.files.map(file => `\`${file}\``).join(', ');
  const local = input.localFiles.length
    ? t('prompts:docs.local', {
        files: input.localFiles.map(item => `${item.repo}/${item.file}`).join(', '),
      })
    : '';
  const scope =
    docs.scope === 'auto'
      ? t('prompts:docs.scopeAuto', { files: list })
      : t('prompts:docs.scopeFiles', { files: list });
  const changes =
    input.changes.length > 0
      ? input.changes
          .map(
            change =>
              `${change.repo}:\n${change.commits.map(subject => `  - ${subject}`).join('\n')}${change.more > 0 ? t('prompts:docs.more', { count: change.more }) : ''}`,
          )
          .join('\n')
      : t('prompts:docs.noChanges');
  const agents = docs.files.filter(file => file === 'CLAUDE.md' || file === 'AGENTS.md');
  const sync =
    agents.length > 1 ? t('prompts:docs.sync', { files: agents.join(t('prompts:docs.and')) }) : '';
  const optimize = docs.optimize ? t('prompts:docs.optimize') : '';
  return t('prompts:docs.body', {
    project: input.projectName,
    repos: input.repos,
    changes,
    scope,
    primary,
    sync,
    optimize,
    local,
  });
}

// Фокус проекта: какие задачи агент заводит сам. Все виды включены — ограничения нет и приписки тоже
export function focusAddendum(focus: TaskFocusKind[]): string {
  if (TASK_FOCUS_KINDS.every(kind => focus.includes(kind))) return '';
  const allowed = focus.map(kind => `- ${focusPrompt(kind)}`).join('\n');
  const banned = TASK_FOCUS_KINDS.filter(kind => !focus.includes(kind))
    .map(kind => `- ${focusPrompt(kind)}`)
    .join('\n');
  return t('prompts:focus', { allowed, banned });
}

// Как вести работу: доводить задачу до конца и кто заводит новые задачи. planning — сессию планирования
// запустил человек: запрет на новые задачи к ней не относится
export function workflowAddendum(workflow: WorkflowSettings, planning: boolean): string {
  const parts: string[] = [];
  if (workflow.delivery === 'complete') {
    const layers = workflow.layers.map(layer => `- ${layer}`).join('\n');
    parts.push(
      t('prompts:workflow.complete', {
        layers,
        content: contentScopePrompt(workflow.content),
        rule: planning
          ? t('prompts:workflow.completePlanning')
          : t('prompts:workflow.completeWork', {
              acceptance: acceptanceActive(workflow)
                ? t('prompts:workflow.completeAcceptance')
                : '',
            }),
      }),
    );
  }
  const author = taskAuthor(workflow);
  if (author !== 'agent' && !planning) {
    parts.push(
      t('prompts:workflow.author', {
        who: author === 'pm' ? t('prompts:workflow.pm') : t('prompts:workflow.human'),
        pmNote: author === 'pm' ? t('prompts:workflow.authorPmNote') : '',
      }),
    );
  }
  return parts.length > 0 ? `\n\n${parts.join('\n\n')}` : '';
}

// Поправка человека в продолженной сессии: агент помнит задачу и сделанное, получает только указание
// Размер задач и метки моделей: кто пишет задачи (планирование, разбиение по ходу, обсуждение), тот и режет их
// по размеру и метит сложность — цикл по метке выбирает модель. Метки берутся из правил проекта
export function taskSizingAddendum(rules: TagRule[]): string {
  const marks = effectiveTagRules(rules).flatMap(rule => {
    const meaning = rule.profile
      ? tagProfileMeaning(rule.profile)
      : rule.chrome
        ? t('prompts:sizing.browser')
        : null;
    return meaning ? [`- [${rule.tag}] — ${meaning}`] : [];
  });
  return t('prompts:sizing.body', {
    marks: [...marks, `- [${NO_BROWSER_TAG}] — ${t('prompts:sizing.noBrowser')}`].join('\n'),
  });
}

function tagProfileMeaning(profile: ModelProfileKey): string | null {
  switch (profile) {
    case 'simple':
      return t('prompts:sizing.simple');
    case 'hard':
      return t('prompts:sizing.hard');
    case 'task':
      return t('prompts:sizing.task');
    default:
      return null;
  }
}

export function steerResumePrompt(text: string): string {
  return t('prompts:steerResume', { text: text.trim() });
}

// Дозаправка свободного слота: браузер занят, нужны задачи без него и в стороне от задач в работе
export function refillAddendum(busy: string[], max: number): string {
  return t('prompts:refill', {
    max,
    busy: busy.map(title => `- ${title}`).join('\n'),
  });
}

// Указание человека проверяющему: он не берётся за код, а учитывает указание в своём решении
export function steerReviewPrompt(text: string): string {
  return t('prompts:steerReview', { text: text.trim() });
}

// То же для проверяющего без продолжения сессии: проверка начинается заново с указанием
export function steerReviewRestartAddendum(text: string): string {
  return t('prompts:steerReviewRestart', { text: text.trim() });
}

// Картинки и файлы в задачах бэклога: ссылки от корня проекта, агент может работать в другой папке
export function attachmentsAddendum(rootDir: string): string {
  return t('prompts:attachments', { root: rootDir });
}

// Запретные пути: что агенту нельзя менять или трогать вовсе. Сторож вернёт любую их правку после сессии
export function protectedPathsAddendum(paths: ProtectedPath[]): string {
  if (paths.length === 0) return '';
  const lines = paths.map(
    item =>
      `- \`${item.pattern}\` — ${item.access === 'all' ? t('prompts:protected.all') : t('prompts:protected.write')}`,
  );
  return t('prompts:protected.body', { lines: lines.join('\n') });
}

// Браузер сессии: выданный Chrome — единственный, свой агент не поднимает, иначе обходит очередь к браузеру
export function browserAddendum(given: boolean): string {
  return t(given ? 'prompts:browser.given' : 'prompts:browser.none');
}

// Старшие записи журналов памяти лежат в архиве: агент ищет по нему, а не читает целиком
export function memoryArchiveAddendum(archiveDir: string): string {
  return t('prompts:archive', { dir: archiveDir });
}

// Ветка, коммиты и пуш: где коммитить, как писать коммиты и что агенту запрещено. Запрещённое цикл оборвёт на ходу
// Правила git и рабочего места: ветка, правила коммитов, запреты, а в слоте параллельной работы — что это копия
// и какие порты её
export function gitRulesAddendum(project: Project, branch: string | null): string {
  const loop = project.config.loop;
  const slot = project.slot;
  const ports = Object.entries(project.ports);
  const bans = [
    ...(loop.agentPush ? [] : [t('prompts:git.noPush')]),
    ...(loop.agentMerge ? [] : [t('prompts:git.noMerge')]),
  ];
  const lines = [
    (loop.branchMode === 'task' || slot !== null) && branch
      ? t('prompts:git.taskBranch', { branch })
      : t('prompts:git.currentBranch'),
    ...(slot !== null
      ? [
          t('prompts:git.slot', {
            slot,
            dirs: project.config.repos.map(repo => `- ${project.repoDir(repo)}`).join('\n'),
          }),
        ]
      : []),
    ...(slot !== null && ports.length > 0
      ? [
          t('prompts:git.slotPorts', {
            ports: Object.entries(project.env)
              .filter(([name]) => project.config.parallel.ports.some(port => port.env === name))
              .map(([name, value]) => `${name}=${value}`)
              .join(', '),
          }),
        ]
      : []),
    ...(slot !== null && project.config.parallel.start.trim()
      ? [
          t('prompts:git.slotEnvironment', {
            dir: project.workDir,
            restart: [project.config.parallel.stop, project.config.parallel.start]
              .map(command => command.trim())
              .filter(command => command !== '')
              .map(command => project.expand(command))
              .join('\n'),
          }),
        ]
      : []),
    ...(loop.git.commitRules.trim()
      ? [t('prompts:git.rules', { rules: loop.git.commitRules.trim() })]
      : []),
    ...(bans.length > 0 ? [t('prompts:git.bans', { bans: bans.join('; ') })] : []),
  ];
  return t('prompts:git.body', { lines: lines.join('\n\n') });
}

// Роли субагентов для агента без своих субагентов: он выполняет их сам, когда задача доходит до такой работы
export function subagentRolesAddendum(subagents: SessionSubagent[]): string {
  if (subagents.length === 0) return '';
  const roles = subagents.map(subagent =>
    t('prompts:subagents.role', {
      name: subagent.name,
      description: subagent.description,
      prompt: subagent.prompt,
    }),
  );
  return t('prompts:subagents.body', { roles: roles.join('\n\n') });
}

// Поправка с откатом: правки прошлой попытки убраны, задача делается заново с учётом указания
export function steerRevertAddendum(text: string): string {
  return t('prompts:steerRevert', { text: text.trim() });
}

// Поправка для агента без продолжения сессии: задача начинается заново, правки прошлой попытки уже в рабочих папках
export function steerRestartAddendum(text: string): string {
  return t('prompts:steerRestart', { text: text.trim() });
}

// Указания человека из очереди: постоянные, разовые и для планирования
export function notesAddendum(texts: string[]): string {
  if (texts.length === 0) return '';
  return t('prompts:notes', {
    notes: texts.map(text => `- ${text.trim().replaceAll('\n', '\n  ')}`).join('\n'),
  });
}
