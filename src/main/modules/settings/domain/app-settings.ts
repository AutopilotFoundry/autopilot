import { z } from 'zod';

import type { AppSettings } from '@shared/api';

const timeSchema = z.string().regex(/^\d{2}:\d{2}$/);

// Сохраняемая часть настроек: признак токена Telegram вычисляется, сам токен лежит отдельно зашифрованным
export const appSettingsSchema = z.object({
  agentPaths: z.object({ claude: z.string().trim().min(1), codex: z.string().trim().min(1) }),
  notifyOnFailure: z.boolean(),
  notifyOnStop: z.boolean(),
  notifyRunReport: z.boolean(),
  keepRunningInTray: z.boolean(),
  theme: z.enum(['system', 'light', 'dark']),
  digest: z.object({
    enabled: z.boolean(),
    time: timeSchema,
    withSummary: z.boolean(),
    telegramChatId: z.string().trim().min(1).nullable(),
    webhookUrl: z.string().url().startsWith('https://', 'Только https').nullable(),
  }),
  miniWindow: z.object({ enabled: z.boolean(), alwaysOnTop: z.boolean() }),
  onboarded: z.boolean(),
  // Закрытые подсказки первой настройки: закрытая больше не показывается, сброс в настройках возвращает все
  dismissedHints: z.array(z.string().trim().min(1).max(64)).max(200),
});

export type StoredAppSettings = z.infer<typeof appSettingsSchema>;

export const DEFAULT_APP_SETTINGS: StoredAppSettings = {
  agentPaths: { claude: 'claude', codex: 'codex' },
  notifyOnFailure: true,
  notifyOnStop: true,
  notifyRunReport: true,
  keepRunningInTray: true,
  theme: 'system',
  digest: { enabled: false, time: '09:00', withSummary: false, telegramChatId: null, webhookUrl: null },
  miniWindow: { enabled: false, alwaysOnTop: true },
  onboarded: false,
  dismissedHints: [],
};

// Сохранённые настройки любой прошлой версии: неизвестное отбрасывается, недостающее берётся по умолчанию.
// До выбора агента путь к Claude хранился в claudePath
const storedSchema = appSettingsSchema.partial().extend({ claudePath: z.string().trim().min(1).optional() });

export function restoreAppSettings(stored: unknown): StoredAppSettings {
  const parsed = storedSchema.safeParse(stored);
  if (!parsed.success) return DEFAULT_APP_SETTINGS;
  const { claudePath, ...rest } = parsed.data;
  const agentPaths = rest.agentPaths ?? { ...DEFAULT_APP_SETTINGS.agentPaths, ...(claudePath ? { claude: claudePath } : {}) };
  return { ...DEFAULT_APP_SETTINGS, ...rest, agentPaths };
}

export function withSecrets(settings: StoredAppSettings, telegramTokenSet: boolean): AppSettings {
  return { ...settings, telegramTokenSet };
}
