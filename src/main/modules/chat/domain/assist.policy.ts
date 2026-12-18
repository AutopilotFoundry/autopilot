import type { AssistEnvironment, AssistField, AssistMode, AssistSetup } from '@shared/assist';
import { assistEnvironmentSchema, assistSetupSchema } from '@shared/assist';
import { focusPrompt, TASK_FOCUS_KINDS } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';
import type { WorkStyle } from '@shared/work-style';

import { t } from '../../../shared/i18n';

// Промпты подсказок ИИ и разбор ответа быстрой настройки
export class AssistPolicy {
  public fieldPrompt(input: {
    field: AssistField;
    config: ProjectConfig;
    repos: { name: string; dir: string }[];
    current: string;
    wish: string;
  }): string {
    const current = input.current.trim()
      ? t('prompts:assist.current', { current: input.current.trim() })
      : '';
    const wish = input.wish.trim() ? t('prompts:assist.wish', { wish: input.wish.trim() }) : '';
    // У видео-канала идея и цели — про вирусность роликов; папка пустая, читать в ней нечего
    if (input.config.kind === 'content' && (input.field === 'idea' || input.field === 'goals')) {
      const { config } = input;
      return t('prompts:assist.contentField', {
        project: config.name,
        idea:
          input.field !== 'idea' && config.idea.trim()
            ? t('prompts:assist.introIdea', { idea: config.idea.trim() })
            : '',
        goals:
          input.field !== 'goals' && config.goals.trim()
            ? t('prompts:assist.introGoals', { goals: config.goals.trim() })
            : '',
        task: t(`prompts:assist.contentFields.${input.field}`),
        current,
        wish,
      });
    }
    return t('prompts:assist.field', {
      intro: this.intro(input.config, input.repos),
      task: t(`prompts:assist.fields.${input.field}`),
      current,
      wish,
    });
  }

  public setupPrompt(input: {
    config: ProjectConfig;
    repos: { name: string; dir: string }[];
    wish: string;
    mode: AssistMode;
    style: WorkStyle;
  }): string {
    const focus = TASK_FOCUS_KINDS.map(kind => `${kind} — ${focusPrompt(kind)}`).join('; ');
    return t('prompts:assist.setup', {
      intro: this.intro(input.config, input.repos),
      wish: input.wish.trim() || t('prompts:assist.noWish'),
      mode: t(`prompts:assist.modes.${input.mode}`),
      style: t(`prompts:assist.styles.${input.style}`),
      environment: t('prompts:assist.environmentRules'),
      kinds: TASK_FOCUS_KINDS.join(', '),
      focus,
    });
  }

  // null — ответ не разобрался
  public parseSetup(text: string): AssistSetup | null {
    const parsed = assistSetupSchema.safeParse(jsonOf(text));
    return parsed.success ? parsed.data : null;
  }

  public environmentPrompt(input: {
    config: ProjectConfig;
    repos: { name: string; dir: string }[];
    wish: string;
  }): string {
    return t('prompts:assist.environment', {
      intro: this.intro(input.config, input.repos),
      wish: input.wish.trim() || t('prompts:assist.noWish'),
      rules: t('prompts:assist.environmentRules'),
    });
  }

  // null — ответ не разобрался
  public parseEnvironment(text: string): AssistEnvironment | null {
    const parsed = assistEnvironmentSchema.safeParse(jsonOf(text));
    return parsed.success ? parsed.data : null;
  }

  // Ответ поля без обёртки в блок кода
  public cleanField(text: string): string {
    const trimmed = text.trim();
    const fenced = /^```[a-z]*\n([\s\S]*?)\n```$/.exec(trimmed);
    return (fenced?.[1] ?? trimmed).trim();
  }

  private intro(config: ProjectConfig, repos: { name: string; dir: string }[]): string {
    return t('prompts:assist.intro', {
      project: config.name,
      repos: repos.map(repo => `- ${repo.name}: ${repo.dir}`).join('\n'),
      idea: config.idea.trim() ? t('prompts:assist.introIdea', { idea: config.idea.trim() }) : '',
      goals: config.goals.trim()
        ? t('prompts:assist.introGoals', { goals: config.goals.trim() })
        : '',
    });
  }
}

// JSON из ответа агента: от первой фигурной скобки до последней; null — не JSON
function jsonOf(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
