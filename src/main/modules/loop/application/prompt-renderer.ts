import { relative } from 'node:path';

import { TASK_FOCUS_KINDS, TASK_FOCUS_LABELS } from '@shared/project-config';
import type { Check, ProjectConfig, SessionSubagent, TaskFocusKind } from '@shared/project-config';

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
      docs: config.docs.file,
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
export function docsUpkeepAddendum(file: string, localRepos: string[]): string {
  const local = localRepos.length
    ? ` В репозиториях ${localRepos.join(', ')} ${file} в .gitignore: там правь файл, но не коммить его и не добавляй
через git add -f.`
    : '';
  return `

## Документ проекта

После задачи сверь ${file} в корне каждого репозитория, который менял, с текущим кодом: назначение, архитектура,
команды, конвенции, важные решения. Исправь устаревшее, допиши новое, убери неверное. Пиши коротко, как справочник,
а не журнал изменений. Если файла нет — создай. Если всё актуально — ничего не меняй. Правку закоммить отдельным
коммитом docs.${local}`;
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

// Поправка человека в продолженной сессии: агент помнит задачу и сделанное, получает только указание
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
