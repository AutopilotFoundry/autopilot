import { acceptance as enAcceptance } from './en/acceptance';
import { agent as enAgent } from './en/agent';
import { backlog as enBacklog } from './en/backlog';
import { chat as enChat } from './en/chat';
import { common as enCommon } from './en/common';
import { config as enConfig } from './en/config';
import { content as enContent } from './en/content';
import { desktop as enDesktop } from './en/desktop';
import { editors as enEditors } from './en/editors';
import { errors as enErrors } from './en/errors';
import { files as enFiles } from './en/files';
import { home as enHome } from './en/home';
import { iteration as enIteration } from './en/iteration';
import { journal as enJournal } from './en/journal';
import { layout as enLayout } from './en/layout';
import { loop as enLoop } from './en/loop';
import { progress as enProgress } from './en/progress';
import { prompts as enPrompts } from './en/prompts';
import { report as enReport } from './en/report';
import { review as enReview } from './en/review';
import { settings as enSettings } from './en/settings';
import { stats as enStats } from './en/stats';
import { telegram as enTelegram } from './en/telegram';
import { ui as enUi } from './en/ui';
import { validation as enValidation } from './en/validation';
import { wizard as enWizard } from './en/wizard';
import { acceptance as ruAcceptance } from './ru/acceptance';
import { agent as ruAgent } from './ru/agent';
import { backlog as ruBacklog } from './ru/backlog';
import { chat as ruChat } from './ru/chat';
import { common as ruCommon } from './ru/common';
import { config as ruConfig } from './ru/config';
import { content as ruContent } from './ru/content';
import { desktop as ruDesktop } from './ru/desktop';
import { editors as ruEditors } from './ru/editors';
import { errors as ruErrors } from './ru/errors';
import { files as ruFiles } from './ru/files';
import { home as ruHome } from './ru/home';
import { iteration as ruIteration } from './ru/iteration';
import { journal as ruJournal } from './ru/journal';
import { layout as ruLayout } from './ru/layout';
import { loop as ruLoop } from './ru/loop';
import { progress as ruProgress } from './ru/progress';
import { prompts as ruPrompts } from './ru/prompts';
import { report as ruReport } from './ru/report';
import { review as ruReview } from './ru/review';
import { settings as ruSettings } from './ru/settings';
import { stats as ruStats } from './ru/stats';
import { telegram as ruTelegram } from './ru/telegram';
import { ui as ruUi } from './ru/ui';
import { validation as ruValidation } from './ru/validation';
import { wizard as ruWizard } from './ru/wizard';

// Словари по пространствам имён: интерфейс окна, ошибки, Telegram, журнал цикла и промпты агентам.
// Русский словарь проверяется по форме английского (Translation), поэтому пропущенный ключ — ошибка tsc
export const DEFAULT_NAMESPACE = 'common';

const en = {
  acceptance: enAcceptance,
  agent: enAgent,
  backlog: enBacklog,
  chat: enChat,
  common: enCommon,
  config: enConfig,
  content: enContent,
  desktop: enDesktop,
  editors: enEditors,
  errors: enErrors,
  files: enFiles,
  home: enHome,
  iteration: enIteration,
  journal: enJournal,
  layout: enLayout,
  loop: enLoop,
  progress: enProgress,
  prompts: enPrompts,
  report: enReport,
  review: enReview,
  settings: enSettings,
  stats: enStats,
  telegram: enTelegram,
  ui: enUi,
  validation: enValidation,
  wizard: enWizard,
};

export const RESOURCES = {
  en,
  ru: {
    acceptance: ruAcceptance,
    agent: ruAgent,
    backlog: ruBacklog,
    chat: ruChat,
    common: ruCommon,
    config: ruConfig,
    content: ruContent,
    desktop: ruDesktop,
    editors: ruEditors,
    errors: ruErrors,
    files: ruFiles,
    home: ruHome,
    iteration: ruIteration,
    journal: ruJournal,
    layout: ruLayout,
    loop: ruLoop,
    progress: ruProgress,
    prompts: ruPrompts,
    report: ruReport,
    review: ruReview,
    settings: ruSettings,
    stats: ruStats,
    telegram: ruTelegram,
    ui: ruUi,
    validation: ruValidation,
    wizard: ruWizard,
  },
};

export type Resources = typeof en;
export type Namespace = keyof Resources;
export const NAMESPACES = [
  'acceptance',
  'agent',
  'backlog',
  'chat',
  'common',
  'config',
  'content',
  'desktop',
  'editors',
  'errors',
  'files',
  'home',
  'iteration',
  'journal',
  'layout',
  'loop',
  'progress',
  'prompts',
  'report',
  'review',
  'settings',
  'stats',
  'telegram',
  'ui',
  'validation',
  'wizard',
] as const satisfies readonly Namespace[];
