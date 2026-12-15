import { relative } from 'node:path';

import {
  acceptanceActive,
  CONTENT_SCOPE_LABELS,
  effectiveTagRules,
  TASK_FOCUS_KINDS,
  TASK_FOCUS_LABELS,
  taskAuthor,
} from '@shared/project-config';
import type {
  Check,
  DocsSettings,
  LoopSettings,
  ModelProfileKey,
  ProjectConfig,
  ProtectedPath,
  SessionSubagent,
  TagRule,
  TaskFocusKind,
  WorkflowSettings,
} from '@shared/project-config';

import type { Project } from '../../project';
import type { DocsChange } from '../domain/polices/docs-upkeep.policy';

// Подстановки в промптах: {{loopDir}}, {{workDir}}, {{repos}}, {{checks}}, {{idea}}, {{goals}}, {{name}}, {{docs}}
export class PromptRenderer {
  public render(template: string, project: Project): string {
    const config = project.config;
    const values: Record<string, string> = {
      name: config.name,
      loopDir: project.loopDir,
      workDir: project.workDir,
      repos: this.repos(project, config),
      checks: this.checks(config),
      idea: config.idea.trim() || '(идея не описана)',
      goals: config.goals.trim() || '(цели не описаны)',
      docs: config.docs.files.join(', '),
    };
    // Встроенные подстановки важнее своих: {{repos}} всегда означает список репозиториев проекта
    const all: Record<string, string> = { ...config.variables, ...values };
    return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => all[key] ?? match);
  }

  private repos(project: Project, config: ProjectConfig): string {
    return config.repos
      .map(repo => {
        const path = relative(project.workDir, project.repoDir(repo)) || '.';
        return `- ${repo.name} (${repo.kind === 'lib' ? 'библиотека' : 'приложение'}): ${path}`;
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
        return `\`${check.command}\` (число «${check.countPattern}» не растёт)`;
      case 'progressive':
        return `\`${check.fullCommand}\` (пока есть старый долг — только изменённые файлы)`;
    }
  }
}

export const PLAN_ONLY_ADDENDUM = `

## Только планирование

Эта сессия запущена человеком для планирования. Код не меняй и ничего не коммить: проанализируй проект по
правилам выше и заведи до 5 новых задач по важности командой autopilot task add, кратко запиши обоснование в
analysis.md и выйди.`;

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
    ? `\nВ .gitignore (правь на месте, не коммить и не добавляй через git add -f): ${input.localFiles.map(item => `${item.repo}/${item.file}`).join(', ')}.`
    : '';
  const scope =
    docs.scope === 'auto'
      ? `Найди документацию сам: файлы инструкций агентов (CLAUDE.md и AGENTS.md в корне и в подпапках, GEMINI.md,
.cursor/rules, .github/copilot-instructions.md и подобные), README, папку docs и другие описания устройства проекта.
Обязательно поддерживай: ${list}.`
      : `Только эти файлы в корне репозитория: ${list} (шаблоны с * — все подходящие файлы).`;
  const changes =
    input.changes.length > 0
      ? input.changes
          .map(
            change =>
              `${change.repo}:\n${change.commits.map(subject => `  - ${subject}`).join('\n')}${change.more > 0 ? `\n  … и ещё ${change.more} раньше` : ''}`,
          )
          .join('\n')
      : '(коммитов задач не было: сверь документацию с кодом целиком)';
  const agents = docs.files.filter(file => file === 'CLAUDE.md' || file === 'AGENTS.md');
  const sync =
    agents.length > 1
      ? `\n${agents.join(' и ')} читают разные агенты: держи в них одну картину проекта. Общее можно вынести в один файл и сослаться на него из другого, но каждый должен сам по себе давать агенту верный старт.`
      : '';
  const optimize = docs.optimize
    ? `\nДержи документацию компактной, но верной: её читает каждая сессия в каждом запросе, лишняя строка стоит токенов
много раз. Новое пиши одной-двумя строками правила, а не абзацем; дописал — сократи или убери рядом устаревшее, чтобы
файл не рос без нужды. Убирай повторы между файлами и с промптом цикла (ветки, коммиты, бэклог он даёт сам),
сворачивай историю изменений в правила, оставляй то, без чего агент ошибётся: устройство, команды, конвенции,
неочевидные решения и их причины. Длинные справочные разделы выноси в docs/ и ссылайся на них.`
    : '';
  return `Ты автономный агент проекта «${input.projectName}». Эта сессия — только сверка документации проекта с кодом:
задач бэклога не делай и код не меняй.

Репозитории:
${input.repos}

Что изменилось после прошлой сверки (коммиты задач по репозиториям):
${changes}

Сверь с текущим кодом документацию репозиториев, где был код. ${scope} Назначение, архитектура, команды, конвенции,
важные решения: исправь устаревшее, допиши новое, убери неверное. Пиши как справочник, а не журнал изменений. Если
${primary} нет — создай его; остальные файлы не заводи без нужды. Если всё актуально — ничего не меняй.${sync}${optimize}${local}
Правку закоммить отдельным коммитом docs в каждом изменённом репозитории.`;
}

// Фокус проекта: какие задачи агент заводит сам. Все виды включены — ограничения нет и приписки тоже
export function focusAddendum(focus: TaskFocusKind[]): string {
  if (TASK_FOCUS_KINDS.every(kind => focus.includes(kind))) return '';
  const allowed = focus.map(kind => `- ${TASK_FOCUS_LABELS[kind].prompt}`).join('\n');
  const banned = TASK_FOCUS_KINDS.filter(kind => !focus.includes(kind))
    .map(kind => `- ${TASK_FOCUS_LABELS[kind].prompt}`)
    .join('\n');
  return `

## Фокус проекта

Решение человека. Новые задачи в бэклог (при планировании и при разбиении задачи) заводи только таких видов:
${allowed}

Задач таких видов не заводи, даже если видишь повод:
${banned}

Явные ошибки в коде, который меняешь по задаче, по-прежнему исправляй в рамках этой задачи.`;
}

// Как вести работу: доводить задачу до конца и кто заводит новые задачи. planning — сессию планирования
// запустил человек: запрет на новые задачи к ней не относится
export function workflowAddendum(workflow: WorkflowSettings, planning: boolean): string {
  const parts: string[] = [];
  if (workflow.delivery === 'complete') {
    const layers = workflow.layers.map(layer => `- ${layer}`).join('\n');
    parts.push(`## Доводка до конца

Решение человека: задача бэклога считается сделанной, только когда она работает для пользователя целиком. Готово —
это все применимые к ней слои:
${layers}

Наполнение: ${CONTENT_SCOPE_LABELS[workflow.content].prompt}.

${
  planning
    ? 'При планировании сначала ищи начатые и недоделанные возможности (нет интерфейса, нет связки частей, нет наполнения) и заводи задачи на них выше новых.'
    : `Задача делится на подзадачи, ты делаешь одну за сессию. Недоделанный слой своей задачи ставь подзадачей через split,
а не новой задачей.${acceptanceActive(workflow) ? ' Когда закроются все подзадачи, задачу проверят техревьюер и продакт-менеджер и вернут недостающее подзадачами.' : ''}`
}`);
  }
  const author = taskAuthor(workflow);
  if (author !== 'agent' && !planning) {
    const who = author === 'pm' ? 'продакт-менеджер' : 'человек';
    parts.push(`## Задачи ставит ${who}

Решение человека: новых задач не заводи — ни когда открытых не осталось, ни «заодно» по ходу работы. Можно только
разбить свою подзадачу на части (split). Идеи для новых задач кратко запиши в analysis.md${author === 'pm' ? ': продакт-менеджер прочтёт их при планировании' : ''}.`);
  }
  return parts.length > 0 ? `\n\n${parts.join('\n\n')}` : '';
}

// Поправка человека в продолженной сессии: агент помнит задачу и сделанное, получает только указание
// Размер задач и метки моделей: кто пишет задачи (планирование, разбиение по ходу, обсуждение), тот и режет их
// по размеру и метит сложность — цикл по метке выбирает модель. Метки берутся из правил проекта
export function taskSizingAddendum(rules: TagRule[]): string {
  const marks = effectiveTagRules(rules).flatMap(rule => {
    const meaning = rule.profile
      ? TAG_PROFILE_MEANING[rule.profile]
      : rule.chrome
        ? 'нужна проверка в браузере'
        : null;
    return meaning ? [`- [${rule.tag}] — ${meaning}`] : [];
  });
  return `

## Размер и метки задач

Задача бэклога — одна возможность целиком; подзадача — одно законченное изменение на одну сессию. Подзадачу больше
сессии сначала раздели (split) на 2–4 части по смыслу (первой — та, без которой остальные не проверить) и делай
первую. Метки в tags задач и подзадач выбирают модель и инструменты:
${marks.join('\n')}
Без метки задача идёт обычной моделью. [hard] ставь только там, где без сильной модели не обойтись: архитектура,
сложная логика, сквозная связка нескольких частей; простое и однослойное — меткой простой задачи.`;
}

const TAG_PROFILE_MEANING: Partial<Record<ModelProfileKey, string>> = {
  simple: 'простая: одна правка в одном слое, данные, тексты, мелкий баг (дешёвая модель)',
  hard: 'сложная: архитектура, сквозная возможность через несколько частей, тонкая логика (сильная модель)',
  task: 'обычная задача',
};

export function steerResumePrompt(text: string): string {
  return `Человек остановил тебя на ходу и даёт указание. Оно важнее твоего текущего плана:

${text.trim()}

Продолжи задачу с учётом указания. Незаконченную команду, на которой тебя остановили, не повторяй, если указание её не требует.`;
}

// Картинки и файлы в задачах бэклога: ссылки от корня проекта, агент может работать в другой папке
export function attachmentsAddendum(rootDir: string): string {
  return `

## Вложения в задачах

Ссылки вида \`.autopilot/attachments/…\` в задачах бэклога считаются от корня проекта: ${rootDir}.
Открой вложения своей задачи и учти их; картинки смотри инструментом чтения файлов.
`;
}

// Запретные пути: что агенту нельзя менять или трогать вовсе. Сторож вернёт любую их правку после сессии
export function protectedPathsAddendum(paths: ProtectedPath[]): string {
  if (paths.length === 0) return '';
  const lines = paths.map(
    item => `- \`${item.pattern}\` — ${item.access === 'all' ? 'не читай и не меняй' : 'не меняй'}`,
  );
  return `

## Запретные файлы

Решение человека, в каждом репозитории (шаблон без слэша — в любой папке):
${lines.join('\n')}
Не обходи запрет ни инструментами, ни командами оболочки. Если задача требует такой правки — не делай её,
опиши в analysis.md, что и почему нужно поменять, и продолжай остальное. Любая правка этих файлов будет отменена.
`;
}

// Старшие записи журналов памяти лежат в архиве: агент ищет по нему, а не читает целиком
export function memoryArchiveAddendum(archiveDir: string): string {
  return `\n\n## Архив памяти цикла\n\nСтаршие записи decisions.md и analysis.md цикл переносит в ${archiveDir}. Не читай архив целиком: когда задача касается старого решения или механики, ищи в нём по ключевым словам (grep -n -i) и читай найденное кусками.\n`;
}

// Ветка, коммиты и пуш: где коммитить, как писать коммиты и что агенту запрещено. Запрещённое цикл оборвёт на ходу
export function gitRulesAddendum(loop: LoopSettings, branch: string | null): string {
  const bans = [
    ...(loop.agentPush ? [] : ['не пушь (git push, gh pr create): отправку решает человек']),
    ...(loop.agentMerge
      ? []
      : [
          'не вливай в основные ветки и не переключайся на main или master (git merge, gh pr merge)',
        ]),
  ];
  const lines = [
    loop.branchMode === 'task' && branch
      ? `Коммить в ветку задачи ${branch}: цикл уже переключил на неё репозитории. Ветки не меняй и не создавай.`
      : 'Коммить в текущую ветку. Ветки не меняй и не создавай: ветку ведёт цикл.',
    ...(loop.git.commitRules.trim()
      ? [`Пожелания человека к коммитам:\n${loop.git.commitRules.trim()}`]
      : []),
    ...(bans.length > 0
      ? [`Решение человека: ${bans.join('; ')}. Такие команды цикл остановит.`]
      : []),
  ];
  return `\n\n## Git\n\n${lines.join('\n\n')}\n`;
}

// Роли субагентов для агента без своих субагентов: он выполняет их сам, когда задача доходит до такой работы
export function subagentRolesAddendum(subagents: SessionSubagent[]): string {
  if (subagents.length === 0) return '';
  const roles = subagents.map(
    subagent => `### ${subagent.name}\nКогда: ${subagent.description}\n\n${subagent.prompt}`,
  );
  return `

## Роли помощников

Своих субагентов у тебя нет: когда задача доходит до работы одной из ролей, выполни её сам по инструкции роли.

${roles.join('\n\n')}
`;
}

// Поправка с откатом: правки прошлой попытки убраны, задача делается заново с учётом указания
export function steerRevertAddendum(text: string): string {
  return `

## Поправка человека

Прошлую попытку этой итерации человек остановил и откатил: рабочие папки вернулись к состоянию до итерации.
Сделай задачу заново, следуя указанию человека. Оно важнее остального промпта:

${text.trim()}
`;
}

// Поправка для агента без продолжения сессии: задача начинается заново, правки прошлой попытки уже в рабочих папках
export function steerRestartAddendum(text: string): string {
  return `

## Поправка человека

Прошлую попытку этой итерации человек остановил: её правки остались в рабочих папках (git status), доведи их.
Указание человека важнее остального промпта:

${text.trim()}`;
}

// Указания человека из очереди: постоянные, разовые и для планирования
export function notesAddendum(texts: string[]): string {
  if (texts.length === 0) return '';
  return `

## Указания человека

Решения человека для этой итерации, они важнее общих правил промпта:
${texts.map(text => `- ${text.trim().replaceAll('\n', '\n  ')}`).join('\n')}`;
}
