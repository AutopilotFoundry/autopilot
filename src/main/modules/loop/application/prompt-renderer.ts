import { relative } from 'node:path';

import {
  CONTENT_SCOPE_LABELS,
  effectiveTagRules,
  TASK_FOCUS_KINDS,
  TASK_FOCUS_LABELS,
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
правилам выше и допиши в бэклог до 5 новых задач "- [ ]" по важности, кратко запиши обоснование в analysis.md и выйди.`;

// Раз в несколько задач: агент сверяет общий документ проекта с кодом, чтобы следующие сессии и другие агенты
// начинали с верной картины. В репозиториях, где документ в .gitignore, он локальный: правится без коммита
// localFiles — файлы в .gitignore по репозиториям: их правят на месте, но не коммитят
export function docsUpkeepAddendum(
  docs: DocsSettings,
  localFiles: { repo: string; file: string }[],
): string {
  const [primary = 'CLAUDE.md'] = docs.files;
  const list = docs.files.map(file => `\`${file}\``).join(', ');
  const local = localFiles.length
    ? `\nВ .gitignore (правь на месте, не коммить и не добавляй через git add -f): ${localFiles.map(item => `${item.repo}/${item.file}`).join(', ')}.`
    : '';
  const scope =
    docs.scope === 'auto'
      ? `документацию каждого репозитория, который менял. Найди её сам: файлы инструкций агентов (CLAUDE.md и
AGENTS.md в корне и в подпапках, GEMINI.md, .cursor/rules, .github/copilot-instructions.md и подобные), README,
папку docs и другие описания устройства проекта. Обязательно поддерживай: ${list}.`
      : `документацию в корне каждого репозитория, который менял, — только эти файлы: ${list} (шаблоны с * — все
подходящие файлы).`;
  const agents = docs.files.filter(file => file === 'CLAUDE.md' || file === 'AGENTS.md');
  const sync =
    agents.length > 1
      ? `\n${agents.join(' и ')} читают разные агенты: держи в них одну картину проекта. Общее можно вынести в один файл и сослаться на него из другого, но каждый должен сам по себе давать агенту верный старт.`
      : '';
  const optimize = docs.optimize
    ? `\nОптимизируй документацию: её читает каждая сессия, и лишнее стоит токенов. Убирай повторы между файлами и устаревшее,
сворачивай историю изменений в правила, оставляй то, без чего агент ошибётся: устройство, команды, конвенции,
неочевидные решения и их причины. Длинные справочные разделы выноси в docs/ и ссылайся на них.`
    : '';
  return `

## Документация проекта

После задачи сверь с текущим кодом ${scope} Назначение, архитектура, команды, конвенции, важные решения: исправь
устаревшее, допиши новое, убери неверное. Пиши как справочник, а не журнал изменений. Если ${primary} нет — создай
его; остальные файлы не заводи без нужды. Если всё актуально — ничего не меняй.${sync}${optimize}${local}
Правку закоммить отдельным коммитом docs.`;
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

// Как вести работу: доводить возможность до конца и кто заводит новые задачи. planning — сессию планирования
// запустил человек: запрет на новые задачи к ней не относится
// Файл сдачи в папке цикла: появился после итерации — цикл запускает приёмку
export const HANDOFF_FILE = 'handoff.json';

// handoffPath — куда агент кладёт сдачу законченной возможности на приёмку
export function workflowAddendum(
  workflow: WorkflowSettings,
  planning: boolean,
  handoffPath: string,
): string {
  const parts: string[] = [];
  if (workflow.delivery === 'complete') {
    const layers = workflow.layers.map(layer => `- ${layer}`).join('\n');
    parts.push(`## Доводка до конца

Решение человека: возможность считается сделанной, только когда она работает для пользователя целиком. Готово —
это все применимые к задаче слои:
${layers}

Наполнение: ${CONTENT_SCOPE_LABELS[workflow.content].prompt}.

Не перескакивай к другим возможностям. Если задача не влезает в сессию, закоммить законченную часть, отметь задачу
"- [x]" и сразу под ней поставь задачи "- [ ]" на каждый недоделанный слой, с тем же названием возможности в начале
(«<возможность>: окно клиента»): они пойдут следующими. Задачи на другие возможности не ставь выше недоделанной.
${planning ? 'При планировании сначала ищи начатые и недоделанные возможности (нет интерфейса, нет связки частей, нет наполнения) и ставь их выше новых.' : 'Пока у текущей возможности есть недоделанные слои, новые возможности не начинай и в бэклог выше них не ставь.'}`);
    if (workflow.acceptance.enabled && !planning)
      parts.push(`## Сдача возможности

Когда закоммичен последний недостающий слой возможности и в бэклоге не осталось её задач, сдай её на приёмку:
запиши файл ${handoffPath} с JSON
{"feature":"название возможности","summary":"что сделано по слоям, с репозиториями и файлами","howToCheck":"как проверить руками: куда зайти, что нажать, что должно появиться"}
Независимый приёмщик проверит возможность целиком${workflow.acceptance.criteria.trim() ? ' по критериям человека' : ''} и вернёт недостающее задачами. Не сдавай недоделанное:
каждая возвращённая задача — лишняя итерация. Задачу, после которой возможность ещё не готова, не сдавай.`);
  }
  if (workflow.newTasks === 'human' && !planning) {
    parts.push(`## Задачи ставит человек

Решение человека: новых задач в бэклог не заводи — ни когда открытых не осталось, ни «заодно» по ходу работы.
Можно только разбить текущую задачу на части${workflow.delivery === 'complete' ? ' и дописать недоделанные слои текущей возможности' : ''}: части ставь сразу под ней.
Если открытых задач "- [ ]" нет — ничего не делай и выйди. Идеи для новых задач кратко запиши в analysis.md.`);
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

Каждая задача в бэклоге — одно законченное изменение, которое влезает в одну сессию: одна возможность или одно
окно, а не «X целиком» с десятком экранов. Широкую задачу, которую ты пишешь или берёшь, сначала разрежь на 2–4
задачи по смыслу прямо на её месте в бэклоге (первой — та, без которой остальные не проверить) и делай первую.
Метки после "- [ ]" выбирают модель и инструменты:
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

// Пуш и слияние: что агенту разрешено. Запрещённое цикл оборвёт на ходу
export function gitRulesAddendum(loop: LoopSettings): string {
  if (loop.agentPush && loop.agentMerge) return '';
  const rules = [
    ...(loop.agentPush ? [] : ['не пушь (git push, gh pr create): отправку решает человек']),
    ...(loop.agentMerge
      ? []
      : [
          'не вливай в основные ветки и не переключайся на main или master (git merge, gh pr merge)',
        ]),
  ];
  return `

## Git

Коммить в текущую ветку. Решение человека: ${rules.join('; ')}. Такие команды цикл остановит.
`;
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
