import { z } from 'zod';

import { cappedList, clippedText } from './agent-output';
import { effortSchema, slotPortSchema, TASK_FOCUS_KINDS } from './project-config';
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

// Что быстрая настройка предлагает новому проекту; каждый пункт сводки объясняет человеку, что и почему
export const assistSetupSchema = z.object({
  name: clippedText(80).pipe(z.string().min(1)),
  idea: clippedText(4000),
  goals: clippedText(6000),
  mode: z.enum(ASSIST_MODES),
  focus: z.array(z.enum(TASK_FOCUS_KINDS)).min(1),
  checks: z
    .array(
      z.object({
        repo: z.string().min(1),
        checks: z.array(
          z.object({ name: z.string().trim().min(1), command: z.string().trim().min(1) }),
        ),
      }),
    )
    .default([]),
  // Параллельная работа: подготовка копии и порты dev-серверов, которые нашёл агент. Сомнительное отбрасывается:
  // ошибка в этой части не должна ломать всю настройку
  parallel: z
    .object({
      setup: clippedText(500).default(''),
      ports: z.array(slotPortSchema).max(5).default([]),
    })
    .catch({ setup: '', ports: [] })
    .default({ setup: '', ports: [] }),
  backlog: clippedText(20_000).default(''),
  summary: cappedList(z.object({ title: z.string().min(1), detail: z.string() }), 12).pipe(
    z.array(z.object({ title: z.string(), detail: z.string() })).min(1),
  ),
});
export type AssistSetup = z.infer<typeof assistSetupSchema>;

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
