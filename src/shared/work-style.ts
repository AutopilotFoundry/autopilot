import type { HumanCheckSettings, ProjectConfig, WorkflowSettings } from './project-config';

// Как человек хочет работать с циклом: сколько свободы у агента и где человек вмешивается. Стиль выставляет
// настройки процесса одним выбором, тонкая настройка остаётся в разделах
// autopilot — агент сам ставит задачи, правит план и доводит возможности до конца, человек проверяет отмеченное;
// partner — задачи на пустом бэклоге ставит продакт-менеджер, план агент только переставляет;
// control — задачи ставит только человек, цикл делает их по одной и ждёт проверки каждой
export const WORK_STYLES = ['autopilot', 'partner', 'control'] as const;
export type WorkStyle = (typeof WORK_STYLES)[number];

interface WorkStyleSettings {
  delivery: WorkflowSettings['delivery'];
  newTasks: WorkflowSettings['newTasks'];
  planEdits: WorkflowSettings['planEdits'];
  humanCheck: HumanCheckSettings;
  pm: boolean;
}

const STYLE_SETTINGS: Record<WorkStyle, WorkStyleSettings> = {
  autopilot: {
    delivery: 'complete',
    newTasks: 'agent',
    planEdits: 'all',
    humanCheck: { scope: 'marked', wait: 'dependents' },
    pm: true,
  },
  partner: {
    delivery: 'complete',
    newTasks: 'pm',
    planEdits: 'order',
    humanCheck: { scope: 'marked', wait: 'dependents' },
    pm: true,
  },
  control: {
    delivery: 'iterative',
    newTasks: 'human',
    planEdits: 'none',
    humanCheck: { scope: 'all', wait: 'loop' },
    pm: false,
  },
};

export function withWorkStyle(config: ProjectConfig, style: WorkStyle): ProjectConfig {
  const settings = STYLE_SETTINGS[style];
  const { workflow } = config;
  return {
    ...config,
    workflow: {
      ...workflow,
      delivery: settings.delivery,
      newTasks: settings.newTasks,
      planEdits: settings.planEdits,
      humanCheck: settings.humanCheck,
      acceptance: {
        ...workflow.acceptance,
        pm: { ...workflow.acceptance.pm, enabled: settings.pm },
      },
    },
  };
}

// Стиль, которому соответствуют настройки процесса; null — человек настроил по-своему
export function workStyleOf(config: ProjectConfig): WorkStyle | null {
  const { workflow } = config;
  return (
    WORK_STYLES.find(style => {
      const settings = STYLE_SETTINGS[style];
      return (
        workflow.delivery === settings.delivery &&
        workflow.newTasks === settings.newTasks &&
        workflow.planEdits === settings.planEdits &&
        workflow.humanCheck.scope === settings.humanCheck.scope &&
        workflow.humanCheck.wait === settings.humanCheck.wait &&
        workflow.acceptance.pm.enabled === settings.pm
      );
    }) ?? null
  );
}
