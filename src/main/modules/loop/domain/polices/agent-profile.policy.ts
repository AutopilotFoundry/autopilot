import { firstOpenTask } from '@shared/backlog';
import { effectiveTagRules, primaryAgent, sessionModel } from '@shared/project-config';
import type { ModelProfileKey, ProjectConfig, TagModel } from '@shared/project-config';

// review — сессия независимого ревьюера: модель профиля «Планирование» или своя модель ревью
export type SessionMode = 'task' | 'fix' | 'plan' | 'review';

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

// Выбор модели и инструментов сессии: планирование, когда открытых задач нет; метки задачи меняют профиль и браузер.
// Браузер решает режим проекта: tagged — по меткам, always — задачам и починкам, never — никогда
export class AgentProfilePolicy {
  public select(config: ProjectConfig, backlog: string, requested: SessionMode): AgentProfile {
    const open = firstOpenTask(backlog);
    const mode: SessionMode = requested === 'task' && !open ? 'plan' : requested;
    const tags = open?.tags ?? [];
    let profile: ModelProfileKey = mode === 'review' ? 'plan' : mode;
    let chrome = false;
    // При нескольких метках у одного агента побеждает последняя по списку правил, как и с профилем
    const tagModels = new Map<string, TagModel>();
    if (mode === 'task') {
      for (const rule of effectiveTagRules(config.tagRules)) {
        if (!tags.includes(rule.tag)) continue;
        if (rule.profile) profile = rule.profile;
        if (rule.chrome && config.browser.mode === 'tagged') chrome = true;
        for (const item of rule.models) tagModels.set(item.agent, item);
      }
    }
    if (config.browser.mode === 'always' && (mode === 'task' || mode === 'fix')) chrome = true;
    const models = [...tagModels.values()];
    const { model, effort } = sessionModel(primaryAgent(config), profile, models);
    return {
      mode,
      profile,
      model,
      effort,
      chrome,
      tagModels: models,
      task: mode === 'task' && open ? open.title : null,
      tags,
    };
  }
}
