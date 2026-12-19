import { z } from 'zod';

import { v } from './i18n/validation';
import { libraryItemSchema } from './library';

// Вид проекта: code — репозитории и проверки кода; content — конвейер коротких видео. Цикл у обоих один:
// проект content тоже репозиторий (исходники роликов), эпизод — задача бэклога, этапы — её подзадачи
export const PROJECT_KINDS = ['code', 'content'] as const;
export const projectKindSchema = z.enum(PROJECT_KINDS);
export type ProjectKind = z.infer<typeof projectKindSchema>;

// Проверка видео по умолчанию: команда рендера эпизода из шаблона и путь готового ролика
export const VIDEO_RENDER = 'npm run render -- {slug}';
export const VIDEO_OUTPUT = 'out/{slug}.mp4';
// Папка эпизодов шаблона: эпизод — подпапка со сценарием и композицией
export const EPISODES_DIR = 'src/episodes';
// Готовые ролики в папке цикла: рендер эпизода, прошедший все проверки, ждёт здесь публикации
export const RELEASES_DIR = 'releases';

// Имя секрета: провайдер генерации (fal, openai, elevenlabs) или площадка с аккаунтом (youtube:main)
export const secretNameSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*(:[\w.-]{1,60})?$/, v('secretName'));

export const ASPECTS = ['9:16', '1:1', '16:9'] as const;
// motion — ролик целиком кодом композиции; animated — генеративные персонажи и сцены, код только собирает;
// mixed — и то и другое по решению агента
export const CONTENT_STYLES = ['motion', 'animated', 'mixed'] as const;
export type ContentStyle = (typeof CONTENT_STYLES)[number];

// lipsync — подгонка губ клипа под реплику: голос героя остаётся одним и тем же во всех роликах
export const GENERATOR_KINDS = ['video', 'image', 'voice', 'music', 'lipsync'] as const;
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

export const PUBLISH_PLATFORMS = ['youtube', 'tiktok', 'instagram'] as const;
export type PublishPlatform = (typeof PUBLISH_PLATFORMS)[number];
// manual — ролик остаётся файлом; approve — публикация после одобрения человеком; auto — сама по расписанию
export const PUBLISH_MODES = ['manual', 'approve', 'auto'] as const;
export type PublishMode = (typeof PUBLISH_MODES)[number];
export const PUBLISH_PRIVACY = ['private', 'unlisted', 'public'] as const;
export type PublishPrivacy = (typeof PUBLISH_PRIVACY)[number];

const nameSchema = z.string().trim().min(1).max(80);

export const characterSchema = z.object({
  name: nameSchema,
  description: z.string().trim().min(1, v('characterDescription')).max(2000),
  // Картинки-образцы из библиотеки проекта (файлы library): по ним генератор держит облик между кадрами
  references: z.array(z.string().trim().min(1)).max(8).default([]),
  // Зерно или идентификатор обученной модели у провайдера, если он такое поддерживает
  seed: z.string().trim().default(''),
  // Голос героя у провайдера озвучки (id голоса ElevenLabs или имя голоса OpenAI): один голос во всех роликах
  voice: z.string().trim().max(100).default(''),
});
export type Character = z.infer<typeof characterSchema>;

export const seriesSchema = z.object({
  name: nameSchema,
  // О чём рубрика: агент планирует эпизоды по этому описанию
  brief: z.string().trim().min(1, v('seriesBrief')),
  tone: z.string().trim().default(''),
  audience: z.string().trim().default(''),
  // Язык роликов рубрики, не интерфейса
  language: z.string().trim().min(2).max(10).default('en'),
  // Роликов в день, которые планирование держит в очереди
  perDay: z.number().min(0).max(24).default(1),
  // Каналы публикации по имени из publish.channels
  channels: z.array(nameSchema).default([]),
  characters: z.array(characterSchema).max(20).default([]),
  styleGuide: z.string().trim().default(''),
  enabled: z.boolean().default(true),
});
export type Series = z.infer<typeof seriesSchema>;

export const generatorSchema = z.object({
  // Ключ адаптера (kling, veo, runway, flux, elevenlabs…); пусто — генерация этого вида выключена
  provider: z.string().trim().default(''),
  model: z.string().trim().default(''),
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
});
export type GeneratorSettings = z.infer<typeof generatorSchema>;

export const channelSchema = z.object({
  name: nameSchema,
  platform: z.enum(PUBLISH_PLATFORMS),
  // Подключённый в настройках приложения аккаунт площадки
  account: z.string().trim().default(''),
  // Время публикаций по местному времени, HH:MM
  times: z.array(z.string().regex(/^\d{2}:\d{2}$/, v('time'))).default([]),
  hashtags: z.array(z.string().trim().min(1)).default([]),
  // Видимость ролика: TikTok до аудита приложения публикует только private
  privacy: z.enum(PUBLISH_PRIVACY).default('private'),
});
export type PublishChannel = z.infer<typeof channelSchema>;

const contentObject = z.object({
  style: z.enum(CONTENT_STYLES),
  format: z.object({
    aspect: z.enum(ASPECTS),
    minSec: z.number().int().min(3).max(600),
    maxSec: z.number().int().min(3).max(600),
    fps: z.number().int().min(12).max(60),
    // Большая сторона кадра в пикселях
    longSide: z.number().int().min(480).max(2160),
  }),
  series: z.array(seriesSchema).max(50),
  generators: z.object({
    video: generatorSchema,
    image: generatorSchema,
    voice: generatorSchema,
    music: generatorSchema,
    lipsync: generatorSchema.default({}),
  }),
  // Рецепт формата: как устроен эпизод, этапы и команды генерации. Пресет заполняет его, человек правит
  playbook: z.string().max(20_000).default(''),
  quality: z.object({
    // Что модель-оценщик проверяет на кадрах готового ролика
    criteria: z.array(z.string().trim().min(1)).max(20),
    // Оценка 0–10, ниже порога ролик не принимается
    // Ниже планки итерация откатывается, а замечания оценщика уходят в сессию починки (loop.fixAttempts)
    minScore: z.number().min(0).max(10),
  }),
  publish: z.object({
    mode: z.enum(PUBLISH_MODES),
    channels: z.array(channelSchema).max(20),
  }),
  // Материалы человека: персонажи, бренд, футаж, музыка. Старые config.json — без библиотеки
  library: z.array(libraryItemSchema).max(500).default([]),
  costs: z.object({
    // Траты на генерацию в долларах; 0 — без ограничения
    maxPerVideoUsd: z.number().min(0),
    maxPerDayUsd: z.number().min(0),
  }),
});
export type ContentSettings = z.infer<typeof contentObject>;

// Функция, а не константа: критерии оценки на языке, в котором создаётся проект
export function defaultContent(criteria: string[]): ContentSettings {
  return {
    style: 'motion',
    format: { aspect: '9:16', minSec: 15, maxSec: 60, fps: 30, longSide: 1920 },
    series: [],
    generators: {
      video: { provider: '', model: '', params: {} },
      image: { provider: '', model: '', params: {} },
      voice: { provider: '', model: '', params: {} },
      music: { provider: '', model: '', params: {} },
      lipsync: { provider: '', model: '', params: {} },
    },
    playbook: '',
    quality: { criteria, minScore: 7 },
    publish: { mode: 'approve', channels: [] },
    library: [],
    costs: { maxPerVideoUsd: 2, maxPerDayUsd: 10 },
  };
}

export const contentSchema = contentObject
  .refine(content => content.format.minSec <= content.format.maxSec, {
    message: v('durationRange'),
    path: ['format', 'maxSec'],
  })
  .nullable()
  .default(null);
