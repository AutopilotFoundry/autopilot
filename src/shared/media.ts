import { z } from 'zod';

import { GENERATOR_KINDS } from './content';

// Запрос генерации от агента: что сделать, для какого эпизода и под каким именем положить файл
export const mediaRequestSchema = z.object({
  kind: z.enum(GENERATOR_KINDS),
  episode: z.string().regex(/^[\w-]{1,60}$/),
  name: z.string().regex(/^[\w-]{1,60}$/),
  // Для голоса — текст реплики
  prompt: z.string().trim().min(1).max(4000),
  // Картинки-образцы (персонаж, первый кадр) — пути от рабочей папки
  references: z.array(z.string().trim().min(1)).max(4).default([]),
  // Длина клипа или музыки в секундах; провайдер может округлить
  seconds: z.number().min(1).max(60).optional(),
  // Голос озвучки: id голоса у провайдера
  voice: z.string().trim().max(100).optional(),
  // Входные файлы от рабочей папки: клип и реплика для lipsync, клип для звука
  video: z.string().trim().min(1).optional(),
  audio: z.string().trim().min(1).optional(),
});
export type MediaRequest = z.infer<typeof mediaRequestSchema>;

export const AGENT_MEDIA_COMMANDS = ['generate', 'list', 'budget', 'release'] as const;
export const agentMediaRequestSchema = z.object({
  token: z.string().min(16).max(200),
  command: z.enum(AGENT_MEDIA_COMMANDS),
  text: z.string().max(60_000).default(''),
});
export type AgentMediaRequest = z.infer<typeof agentMediaRequestSchema>;

export const MEDIA_STATUSES = ['done', 'failed'] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export interface MediaAssetView {
  id: string;
  itemId: string | null;
  episode: string;
  kind: (typeof GENERATOR_KINDS)[number];
  provider: string;
  model: string;
  prompt: string;
  path: string | null;
  costUsd: number;
  status: MediaStatus;
  error: string | null;
  createdAt: string;
}

// Провайдеры генерации: какие виды умеет каждый. Ключ провайдера хранится секретом с тем же именем
export const GENERATOR_PROVIDERS = {
  fal: ['image', 'video', 'music', 'lipsync'],
  openai: ['image', 'voice'],
  elevenlabs: ['voice', 'music'],
} as const satisfies Record<string, readonly (typeof GENERATOR_KINDS)[number][]>;
export type GeneratorProvider = keyof typeof GENERATOR_PROVIDERS;
export const GENERATOR_PROVIDER_NAMES = Object.keys(GENERATOR_PROVIDERS).filter(
  (name): name is GeneratorProvider => name in GENERATOR_PROVIDERS,
);
