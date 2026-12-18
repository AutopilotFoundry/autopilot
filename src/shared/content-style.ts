import type { ContentSettings, ContentStyle, PublishMode } from './content';
import { defaultContent, GENERATOR_KINDS } from './content';
import { t } from './i18n/instance';
import type { LibraryKind } from './library';

// С чего начинается видео-проект: пресет выставляет стиль, длину и публикацию одним выбором, тонкая настройка
// остаётся в разделах. dialogue — два постоянных героя спорят о бытовом убеждении (голоса, губы, субтитры);
// ads — моушн кодом; cartoon — постоянные персонажи из генераторов; facts — озвученные истории
export const CONTENT_PRESETS = ['dialogue', 'ads', 'cartoon', 'facts'] as const;
export type ContentPreset = (typeof CONTENT_PRESETS)[number];

interface PresetSettings {
  style: ContentStyle;
  minSec: number;
  maxSec: number;
  publish: PublishMode;
  criteria: readonly (keyof typeof CRITERIA)[];
  // Материалы, с которыми стиль получается лучше всего: экран библиотеки показывает их списком
  materials: readonly LibraryKind[];
  // Пайплайн формата: генераторы по умолчанию, рецепт эпизода и стартовая рубрика с героями
  pipeline?: () => Pick<ContentSettings, 'generators' | 'playbook' | 'costs'> & {
    series: ContentSettings['series'][number];
  };
}

const CRITERIA = {
  readable: () => t('content:criteria.readable'),
  hook: () => t('content:criteria.hook'),
  consistent: () => t('content:criteria.consistent'),
  artifacts: () => t('content:criteria.artifacts'),
  sound: () => t('content:criteria.sound'),
  lipsync: () => t('content:criteria.lipsync'),
};

// Цены fal и ElevenLabs на декабрь 2026, приблизительно: бюджет считает по ним, точные — на страницах моделей
const generator = (
  provider: string,
  model: string,
  params: ContentSettings['generators']['video']['params'],
): ContentSettings['generators']['video'] => ({ provider, model, params });

function dialoguePipeline(): ReturnType<NonNullable<PresetSettings['pipeline']>> {
  return {
    generators: {
      image: generator('fal', 'fal-ai/nano-banana/edit', { priceUsd: 0.04, num_images: 1 }),
      video: generator('fal', 'fal-ai/kling-video/v3/standard/image-to-video', {
        pricePerSecondUsd: 0.09,
        generate_audio: false,
      }),
      voice: generator('elevenlabs', 'eleven_multilingual_v2', { priceUsd: 0.03 }),
      music: generator('', '', {}),
      lipsync: generator('fal', 'fal-ai/sync-lipsync/v2', { pricePerSecondUsd: 0.05 }),
    },
    playbook: t('content:dialogue.playbook'),
    // 8 планов: кадр, клип 5–10 с и губы — до 6 долларов на эпизод
    costs: { maxPerVideoUsd: 8, maxPerDayUsd: 30 },
    series: {
      name: t('content:dialogue.seriesName'),
      brief: t('content:dialogue.seriesBrief'),
      tone: t('content:dialogue.seriesTone'),
      audience: '',
      language: t('content:dialogue.language'),
      perDay: 2,
      channels: [],
      styleGuide: t('content:dialogue.seriesStyle'),
      enabled: true,
      characters: [
        {
          name: t('content:dialogue.naive'),
          description: t('content:dialogue.naiveAbout'),
          references: [],
          seed: '',
          voice: '',
        },
        {
          name: t('content:dialogue.skeptic'),
          description: t('content:dialogue.skepticAbout'),
          references: [],
          seed: '',
          voice: '',
        },
      ],
    },
  };
}

const PRESET_SETTINGS: Record<ContentPreset, PresetSettings> = {
  dialogue: {
    style: 'animated',
    minSec: 25,
    maxSec: 60,
    publish: 'approve',
    criteria: ['hook', 'consistent', 'lipsync', 'readable', 'artifacts'],
    materials: ['character', 'voice', 'background', 'music'],
    pipeline: dialoguePipeline,
  },
  ads: {
    style: 'motion',
    minSec: 10,
    maxSec: 30,
    publish: 'approve',
    criteria: ['readable', 'hook', 'sound'],
    materials: ['brand', 'product', 'music', 'font'],
  },
  cartoon: {
    style: 'animated',
    minSec: 20,
    maxSec: 60,
    publish: 'approve',
    criteria: ['hook', 'consistent', 'artifacts', 'sound'],
    materials: ['character', 'background', 'voice', 'music'],
  },
  facts: {
    style: 'mixed',
    minSec: 30,
    maxSec: 60,
    publish: 'approve',
    criteria: ['readable', 'hook', 'artifacts', 'sound'],
    materials: ['footage', 'music', 'voice', 'brand'],
  },
};

// Настройки видео по пресету поверх текущих. Каналы и библиотека не трогаются; пресет с пайплайном ставит рецепт и
// свои генераторы только туда, где провайдер не выбран, и стартовую рубрику — если рубрик нет
export function withContentPreset(
  current: ContentSettings | null,
  preset: ContentPreset,
): ContentSettings {
  const settings = PRESET_SETTINGS[preset];
  const criteria = settings.criteria.map(key => CRITERIA[key]());
  const base = current ?? defaultContent(criteria);
  const next: ContentSettings = {
    ...base,
    style: settings.style,
    format: { ...base.format, minSec: settings.minSec, maxSec: settings.maxSec },
    quality: { ...base.quality, criteria },
    publish: { ...base.publish, mode: settings.publish },
  };
  if (!settings.pipeline) return next;
  const pipeline = settings.pipeline();
  const generators = { ...next.generators };
  for (const kind of GENERATOR_KINDS)
    if (!generators[kind].provider) generators[kind] = pipeline.generators[kind];
  return {
    ...next,
    generators,
    playbook: pipeline.playbook,
    costs: current ? next.costs : pipeline.costs,
    series: next.series.length > 0 ? next.series : [pipeline.series],
  };
}

// Материалы, которые стоит загрузить: по пресету, а у своих настроек — по стилю
export function suggestedMaterials(content: ContentSettings): readonly LibraryKind[] {
  const preset = contentPresetOf(content);
  if (preset) return PRESET_SETTINGS[preset].materials;
  return content.style === 'motion'
    ? PRESET_SETTINGS.ads.materials
    : content.style === 'animated'
      ? PRESET_SETTINGS.cartoon.materials
      : PRESET_SETTINGS.facts.materials;
}

// Пресет, которому соответствуют настройки; null — человек настроил по-своему
export function contentPresetOf(content: ContentSettings | null): ContentPreset | null {
  if (!content) return null;
  return (
    CONTENT_PRESETS.find(preset => {
      const settings = PRESET_SETTINGS[preset];
      return (
        content.style === settings.style &&
        content.format.minSec === settings.minSec &&
        content.format.maxSec === settings.maxSec &&
        content.publish.mode === settings.publish
      );
    }) ?? null
  );
}

const ASPECT_RATIO: Record<ContentSettings['format']['aspect'], [number, number]> = {
  '9:16': [9, 16],
  '1:1': [1, 1],
  '16:9': [16, 9],
};

// Размер кадра по соотношению сторон и большей стороне, кратный двум (так требуют кодеки)
export function frameSize(format: ContentSettings['format']): { width: number; height: number } {
  const [w, h] = ASPECT_RATIO[format.aspect];
  const long = format.longSide;
  const even = (value: number): number => Math.round(value / 2) * 2;
  return w > h
    ? { width: long, height: even((long * h) / w) }
    : { width: even((long * w) / h), height: long };
}
