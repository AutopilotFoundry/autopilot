import type { ProjectKind } from '@shared/content';

import { t } from './i18n';

// Разделы настроек проекта по вкладкам, вкладки и разделы в них — от важного к второстепенному: экран строит из них вкладки и меню, поиск и командная палитра ищут по
// названию, описанию и ключевым словам (названия полей и то, как человек мог бы назвать настройку)

export const PROJECT_SETTINGS_TAB_IDS = [
  'project',
  'video',
  'work',
  'parallel',
  'agents',
  'budget',
  'git',
  'more',
] as const;
export type ProjectSettingsTab = (typeof PROJECT_SETTINGS_TAB_IDS)[number];

export interface SettingsSectionMeta {
  id: string;
  tab: ProjectSettingsTab;
  title: string;
  about: string;
  keywords: string;
}

const SECTIONS: { id: SectionId; tab: ProjectSettingsTab }[] = [
  { id: 'general', tab: 'project' },
  { id: 'repos', tab: 'project' },
  { id: 'mode', tab: 'project' },
  { id: 'docs', tab: 'project' },
  { id: 'video-style', tab: 'video' },
  { id: 'video-library', tab: 'video' },
  { id: 'video-series', tab: 'video' },
  { id: 'video-generators', tab: 'video' },
  { id: 'video-quality', tab: 'video' },
  { id: 'video-publish', tab: 'video' },
  { id: 'video-budget', tab: 'video' },
  { id: 'agent-kind', tab: 'agents' },
  { id: 'models', tab: 'agents' },
  { id: 'browser', tab: 'agents' },
  { id: 'tags', tab: 'agents' },
  { id: 'subagents', tab: 'agents' },
  { id: 'agent', tab: 'agents' },
  { id: 'workflow', tab: 'work' },
  { id: 'human-check', tab: 'work' },
  { id: 'parallel', tab: 'parallel' },
  { id: 'parallel-copies', tab: 'parallel' },
  { id: 'parallel-app', tab: 'parallel' },
  { id: 'parallel-exclusive', tab: 'parallel' },
  { id: 'code-review', tab: 'work' },
  { id: 'focus', tab: 'work' },
  { id: 'review', tab: 'work' },
  { id: 'memory', tab: 'work' },
  { id: 'limits', tab: 'budget' },
  { id: 'loop', tab: 'budget' },
  { id: 'branch', tab: 'git' },
  { id: 'protected', tab: 'git' },
  { id: 'variables', tab: 'more' },
  { id: 'copy', tab: 'more' },
  { id: 'danger', tab: 'more' },
];

type SectionId =
  | 'general'
  | 'repos'
  | 'mode'
  | 'docs'
  | 'video-style'
  | 'video-library'
  | 'video-series'
  | 'video-generators'
  | 'video-quality'
  | 'video-publish'
  | 'video-budget'
  | 'agent-kind'
  | 'models'
  | 'browser'
  | 'tags'
  | 'subagents'
  | 'agent'
  | 'workflow'
  | 'human-check'
  | 'parallel'
  | 'parallel-copies'
  | 'parallel-app'
  | 'parallel-exclusive'
  | 'code-review'
  | 'focus'
  | 'review'
  | 'memory'
  | 'limits'
  | 'loop'
  | 'branch'
  | 'protected'
  | 'variables'
  | 'copy'
  | 'danger';

// Вкладка «Видео» есть только у видео-проекта; без вида проекта (палитра вне проекта) видны все
export function projectSettingsTabs(
  kind?: ProjectKind,
): { id: ProjectSettingsTab; title: string }[] {
  return PROJECT_SETTINGS_TAB_IDS.filter(id => id !== 'video' || kind !== 'code').map(id => ({
    id,
    title: t(`editors:tab.${id}`),
  }));
}

// Разделы с текстами на языке интерфейса: название, описание и ключевые слова для поиска
export function projectSettingsSections(kind?: ProjectKind): SettingsSectionMeta[] {
  return SECTIONS.filter(section => section.tab !== 'video' || kind !== 'code').map(section => ({
    ...section,
    title: t(`editors:section.${section.id}.title`),
    about: t(`editors:section.${section.id}.about`),
    keywords: t(`editors:section.${section.id}.keywords`),
  }));
}

// Совпадение раздела с запросом: каждое слово запроса встречается в названии, описании или ключевых словах
export function matchesSettings(section: SettingsSectionMeta, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = `${section.title} ${section.about} ${section.keywords}`.toLowerCase();
  return words.every(word => text.includes(word));
}

export function sectionTab(id: string | undefined): ProjectSettingsTab | null {
  return SECTIONS.find(section => section.id === id)?.tab ?? null;
}

// Разделы настроек приложения: основной экран и расширенный (mode=advanced). Поиск палитры находит их из любого
// места, экран раскрывает нужный режим и прокручивает к разделу
export const APP_SETTINGS_SECTION_IDS = [
  'agents',
  'appearance',
  'language',
  'notify',
  'telegram',
  'video',
  'digest',
  'about',
  'env',
  'tray',
  'mini',
  'data',
  'cli',
] as const;
export type AppSettingsSection = (typeof APP_SETTINGS_SECTION_IDS)[number];

const ADVANCED_APP_SECTIONS: readonly AppSettingsSection[] = ['env', 'tray', 'mini', 'data', 'cli'];

export interface AppSettingsSectionMeta {
  id: AppSettingsSection;
  advanced: boolean;
  title: string;
  about: string;
  keywords: string;
}

export function appSettingsSections(): AppSettingsSectionMeta[] {
  return APP_SETTINGS_SECTION_IDS.map(id => ({
    id,
    advanced: isAdvancedAppSection(id),
    title: t(`settings:section.${id}.title`),
    about: t(`settings:section.${id}.about`),
    keywords: t(`settings:section.${id}.keywords`),
  }));
}

export function isAdvancedAppSection(id: AppSettingsSection): boolean {
  return ADVANCED_APP_SECTIONS.includes(id);
}
