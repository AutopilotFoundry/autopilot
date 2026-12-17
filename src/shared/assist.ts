import { z } from 'zod';

import { cappedList, clippedText } from './agent-output';
import {
  effortSchema,
  protectedPathSchema,
  slotPortSchema,
  TASK_FOCUS_KINDS,
} from './project-config';
import type { ProjectConfig } from './project-config';

// Подсказки ИИ в формах: агент проекта (только чтение) смотрит папку и пишет черновик поля или настройку целиком.
// Ничего не применяется само: человек видит результат и решает

export const ASSIST_FIELDS = ['idea', 'goals', 'backlogRules', 'reviewRules'] as const;
export type AssistField = (typeof ASSIST_FIELDS)[number];

// Кто пишет: агент очереди по ключу (agentKey) и модель с усилием
export const assistChoiceSchema = z.object({
  agent: z.string().min(1),
  model: z.string().trim().min(1).max(80),
  effort: effortSchema,
});
export type AssistChoice = z.infer<typeof assistChoiceSchema>;

// Для чего: подключённый проект или черновик нового (папка и конфигурация из мастера)
export type AssistTarget = { projectId: string } | { rootDir: string; config: ProjectConfig };

export interface AssistAnswer {
  text: string;
  agent: string;
  costUsd: number | null;
}

export const ASSIST_MODES = ['economy', 'balanced', 'quality'] as const;
export type AssistMode = (typeof ASSIST_MODES)[number];

// Окружение слота для параллельной работы: порты, команды подъёма и остановки, папки из проекта. Человек видит
// предложение с пояснениями и применяет его сам
export const assistEnvironmentSchema = z.object({
  ports: z.array(slotPortSchema).max(10).catch([]).default([]),
  start: clippedText(2000).default(''),
  stop: clippedText(2000).default(''),
  copyDirs: z.array(z.string().trim().min(1).max(200)).max(20).catch([]).default([]),
  notes: cappedList(z.string().min(1), 8).default([]),
});
export type AssistEnvironment = z.infer<typeof assistEnvironmentSchema>;

const EMPTY_SETUP_ENVIRONMENT = { setup: '', ports: [], start: '', stop: '', copyDirs: [] };

// Что быстрая настройка предлагает новому проекту; каждый пункт сводки объясняет человеку, что и почему.
// Режим и стиль работы выбирает человек до запуска, агент подстраивает под них остальное. Части, без которых
// проект заводится, разбираются мягко: сомнительное отбрасывается и не ломает всю настройку
export const assistSetupSchema = z.object({
  name: clippedText(80).pipe(z.string().min(1)),
  idea: clippedText(4000),
  goals: clippedText(6000),
  focus: z.array(z.enum(TASK_FOCUS_KINDS)).min(1),
  // Репозитории по именам из списка: приложение или библиотека, быстрые проверки, пересборка библиотеки
  repos: z
    .array(
      z.object({
        repo: z.string().min(1),
        kind: z.enum(['app', 'lib']).optional().catch(undefined),
        checks: z
          .array(z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }))
          .catch([])
          .default([]),
        rebuild: clippedText(500).catch('').default(''),
      }),
    )
    .catch([])
    .default([]),
  // Параллельная работа: подготовка копии и окружение слота (порты, подъём и остановка серверов, файлы из проекта)
  environment: assistEnvironmentSchema
    .omit({ notes: true })
    .extend({ setup: clippedText(500).default('') })
    .catch(EMPTY_SETUP_ENVIRONMENT)
    .default(EMPTY_SETUP_ENVIRONMENT),
  // Слои, из которых состоит готовая возможность этого проекта; пусто — остаются по умолчанию
  layers: z.array(z.string().trim().min(1).max(200)).max(12).catch([]).default([]),
  reviewRules: clippedText(4000).catch('').default(''),
  backlogRules: clippedText(4000).catch('').default(''),
  // Правила коммитов по тому, что принято в проекте (commitlint, история); пусто — остаются по умолчанию
  commitRules: clippedText(4000).catch('').default(''),
  protectedPaths: z.array(protectedPathSchema).max(20).catch([]).default([]),
  backlog: clippedText(20_000).default(''),
  summary: cappedList(z.object({ title: z.string().min(1), detail: z.string() }), 12).pipe(
    z.array(z.object({ title: z.string(), detail: z.string() })).min(1),
  ),
});
export type AssistSetup = z.infer<typeof assistSetupSchema>;

export interface AssistEnvironmentAnswer {
  environment: AssistEnvironment;
  agent: string;
  costUsd: number | null;
}

export interface AssistSetupAnswer {
  setup: AssistSetup;
  agent: string;
  costUsd: number | null;
}
