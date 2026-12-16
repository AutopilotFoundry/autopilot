import { effectiveTagRules, primaryAgent, sessionModel } from '@shared/project-config';
import type { ModelProfileKey, ProjectConfig, TagModel } from '@shared/project-config';
import { NO_BROWSER_TAG } from '@shared/tasks';

// review — сессия независимого ревьюера: модель профиля «Планирование» или своя модель ревью; docs — сверка
// документации с кодом моделью профиля «Задача»
export type SessionMode = 'task' | 'fix' | 'plan' | 'review' | 'docs';

export interface AgentProfile {
  mode: SessionMode;
  profile: ModelProfileKey;
  model: string;
  effort: string;
  chrome: boolean;
  // Модели меток задачи по агентам: каждый агент очереди берёт свою, если она задана
  tagModels: TagModel[];
  task: string | null;
  tags: string[];
}

// Работа сессии: название для истории и метки задачи вместе с метками подзадачи
export interface SessionTask {
  title: string;
  tags: string[];
}

// Выбор модели и инструментов сессии: планирование, когда работы нет; метки задачи меняют профиль и браузер.
// Браузер решает режим проекта: tagged — по меткам, always — задачам и починкам, never — никогда
export class AgentProfilePolicy {
  // Нужен ли браузер работе над задачей с такими метками: always — всегда, tagged — если метка включает браузер
  // Метка [nobrowser] важнее остальных и режима «всегда»: человек явно сказал, что браузер задаче не нужен
  public usesBrowser(config: ProjectConfig, tags: string[]): boolean {
    if (tags.includes(NO_BROWSER_TAG)) return false;
    if (config.browser.mode === 'always') return true;
    if (config.browser.mode === 'never') return false;
    return effectiveTagRules(config.tagRules).some(rule => rule.chrome && tags.includes(rule.tag));
  }

  public select(
    config: ProjectConfig,
    work: SessionTask | null,
    requested: SessionMode,
  ): AgentProfile {
    const mode: SessionMode = requested === 'task' && !work ? 'plan' : requested;
    const tags = work?.tags ?? [];
    let profile: ModelProfileKey = mode === 'review' ? 'plan' : mode === 'docs' ? 'task' : mode;
    let chrome = false;
    // При нескольких метках у одного агента побеждает последняя по списку правил, как и с профилем
    const tagModels = new Map<string, TagModel>();
    if (mode === 'task') {
      for (const rule of effectiveTagRules(config.tagRules)) {
        if (!tags.includes(rule.tag)) continue;
        if (rule.profile) profile = rule.profile;
        for (const item of rule.models) tagModels.set(item.agent, item);
      }
    }
    if (mode === 'task') chrome = this.usesBrowser(config, tags);
    if (config.browser.mode === 'always' && mode === 'fix') chrome = !tags.includes(NO_BROWSER_TAG);
    const models = [...tagModels.values()];
    const { model, effort } = sessionModel(primaryAgent(config), profile, models);
    return {
      mode,
      profile,
      model,
      effort,
      chrome,
      tagModels: models,
      task: mode === 'task' && work ? work.title : null,
      tags,
    };
  }
}
