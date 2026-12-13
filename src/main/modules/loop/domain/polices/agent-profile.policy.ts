import { firstOpenTask } from '@shared/backlog';
import type { ModelProfileKey, ProjectConfig } from '@shared/project-config';

export type SessionMode = 'task' | 'fix' | 'plan';

export interface AgentProfile {
  mode: SessionMode;
  profile: ModelProfileKey;
  model: string;
  effort: string;
  chrome: boolean;
  task: string | null;
  tags: string[];
}

// Выбор модели и инструментов сессии: планирование, когда открытых задач нет; метки задачи меняют профиль и браузер
export class AgentProfilePolicy {
  public select(config: ProjectConfig, backlog: string, requested: SessionMode): AgentProfile {
    const open = firstOpenTask(backlog);
    const mode: SessionMode = requested === 'task' && !open ? 'plan' : requested;
    const tags = open?.tags ?? [];
    let profile: ModelProfileKey = mode;
    let chrome = false;
    if (mode === 'task') {
      for (const rule of config.tagRules) {
        if (!tags.includes(rule.tag)) continue;
        if (rule.profile) profile = rule.profile;
        if (rule.chrome) chrome = true;
      }
    }
    const { model, effort } = config.models[profile];
    return { mode, profile, model, effort, chrome, task: mode === 'task' && open ? open.title : null, tags };
  }
}
