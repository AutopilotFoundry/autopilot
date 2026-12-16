// Языки интерфейса. Английский — исходный: в нём заведены все ключи, остальные языки проверяются по его форме
export const LOCALES = ['en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

// Выбор в настройках: system — язык системы, если он поддержан, иначе английский
export const LANGUAGE_SETTINGS = ['system', ...LOCALES] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];

// Самоназвания языков: в списке выбора язык подписан на себе самом, чтобы его нашёл тот, кто его читает
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ru: 'Русский' };

// Тег для Intl: даты, числа и деньги форматируются по языку интерфейса
export const INTL_TAGS: Record<Locale, string> = { en: 'en-US', ru: 'ru-RU' };

export function isLocale(value: string): value is Locale {
  return LOCALES.some(locale => locale === value);
}

// Первый поддержанный язык из предпочтений системы (en-GB → en, ru-RU → ru)
export function resolveLocale(setting: LanguageSetting, preferred: readonly string[]): Locale {
  if (setting !== 'system') return setting;
  for (const tag of preferred) {
    const base = tag.toLowerCase().split(/[-_]/)[0] ?? '';
    if (isLocale(base)) return base;
  }
  return DEFAULT_LOCALE;
}
