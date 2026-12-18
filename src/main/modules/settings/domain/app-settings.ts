import { z } from 'zod';

import type { AppSettings } from '@shared/api';
import { LANGUAGE_SETTINGS, resolveLocale, v } from '@shared/i18n';
import { customLimitFields } from '@shared/project-config';
import { THEMES } from '@shared/themes';

const THEME_IDS_TUPLE = [THEMES[0].id, ...THEMES.slice(1).map(theme => theme.id)] as const;

export const TELEGRAM_ITERATION_EVENTS = ['all', 'failures', 'off'] as const;
const CHAT_ID = /^-?\d{1,20}$/;

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/);

// Сохраняемая часть настроек: признак токена Telegram вычисляется, сам токен лежит отдельно зашифрованным
export const appSettingsSchema = z.object({
  // OpenCode добавлен позже: сохранённые до него настройки получают имя команды по умолчанию
  agentPaths: z.object({
    claude: z.string().trim().min(1),
    codex: z.string().trim().min(1),
    opencode: z.string().trim().min(1).default('opencode'),
  }),
  notifyOnFailure: z.boolean(),
  notifyOnStop: z.boolean(),
  notifyRunReport: z.boolean(),
  keepRunningInTray: z.boolean(),
  theme: z.enum(THEME_IDS_TUPLE),
  // Язык добавлен позже: сохранённые до него настройки следуют системе
  language: z.enum(LANGUAGE_SETTINGS).default('system'),
  digest: z.object({
    enabled: z.boolean(),
    time: timeSchema,
    withSummary: z.boolean(),
    webhookUrl: z.string().url().startsWith('https://', v('httpsOnly')).nullable(),
  }),
  miniWindow: z.object({ enabled: z.boolean(), alwaysOnTop: z.boolean() }),
  // Telegram бот: чат, привязанный кодом из приложения, получает события и управляет циклами. Команды
  // из других чатов не исполняются
  telegram: z.object({
    chatId: z.string().trim().regex(CHAT_ID).nullable(),
    control: z.boolean(),
    events: z.object({
      // all — каждая итерация, failures — только откаты, off — ничего
      iterations: z.enum(TELEGRAM_ITERATION_EVENTS),
      // Остановка цикла вместе с отчётом за запуск
      stops: z.boolean(),
      // Лимит подписки: переход на запасного агента или ожидание сброса
      limits: z.boolean(),
    }),
  }),
  customAgents: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(64),
        name: z.string().trim().min(1, v('customAgentName')).max(40),
        command: z.string().trim().min(1, v('customAgentCommand')),
        args: z.array(z.string()),
        ...customLimitFields,
      }),
    )
    .max(20),
  checkUpdates: z.boolean(),
  onboarded: z.boolean(),
  // Закрытые подсказки первой настройки: закрытая больше не показывается, сброс в настройках возвращает все
  dismissedHints: z.array(z.string().trim().min(1).max(64)).max(200),
});

export type StoredAppSettings = z.infer<typeof appSettingsSchema>;

export const DEFAULT_APP_SETTINGS: StoredAppSettings = {
  agentPaths: { claude: 'claude', codex: 'codex', opencode: 'opencode' },
  notifyOnFailure: true,
  notifyOnStop: true,
  notifyRunReport: true,
  keepRunningInTray: true,
  theme: 'system',
  language: 'system',
  digest: { enabled: false, time: '09:00', withSummary: false, webhookUrl: null },
  miniWindow: { enabled: false, alwaysOnTop: true },
  telegram: {
    chatId: null,
    control: true,
    events: { iterations: 'all', stops: true, limits: true },
  },
  customAgents: [],
  checkUpdates: true,
  onboarded: false,
  dismissedHints: [],
};

// Сохранённые настройки любой прошлой версии: неизвестное отбрасывается, недостающее берётся по умолчанию.
// До выбора агента путь к Claude хранился в claudePath, до управления из Telegram id чата — в digest.telegramChatId
const storedSchema = appSettingsSchema.partial().extend({
  claudePath: z.string().trim().min(1).optional(),
  digest: appSettingsSchema.shape.digest
    .extend({ telegramChatId: z.string().trim().min(1).nullable().optional() })
    .optional(),
});

export function restoreAppSettings(stored: unknown): StoredAppSettings {
  const parsed = storedSchema.safeParse(stored);
  if (!parsed.success) return DEFAULT_APP_SETTINGS;
  const { claudePath, digest: storedDigest, ...rest } = parsed.data;
  const agentPaths = rest.agentPaths ?? {
    ...DEFAULT_APP_SETTINGS.agentPaths,
    ...(claudePath ? { claude: claudePath } : {}),
  };
  const { telegramChatId, ...digest } = storedDigest ?? {
    ...DEFAULT_APP_SETTINGS.digest,
    telegramChatId: null,
  };
  const legacyChat = telegramChatId && CHAT_ID.test(telegramChatId) ? telegramChatId : null;
  const telegram = rest.telegram ?? { ...DEFAULT_APP_SETTINGS.telegram, chatId: legacyChat };
  return { ...DEFAULT_APP_SETTINGS, ...rest, agentPaths, digest, telegram };
}

// Настройки для окна: признак токена Telegram и язык, раскрытый по языкам системы
export function withDerived(
  settings: StoredAppSettings,
  telegramTokenSet: boolean,
  secretsSet: string[],
  systemLocales: readonly string[],
): AppSettings {
  return {
    ...settings,
    telegramTokenSet,
    secretsSet,
    locale: resolveLocale(settings.language, systemLocales),
  };
}
