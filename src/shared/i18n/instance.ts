import { createI18n } from './create-i18n';
import { DEFAULT_LOCALE, INTL_TAGS, isLocale } from './locale';
import type { Locale } from './locale';
import { NAMESPACES } from './resources';

// Переводчик процесса. Модуль общий, но главный процесс и окно собираются отдельно, поэтому у каждого свой
// экземпляр: язык главного процесса ставит корень композиции из настроек, язык окна приходит через мост.
// Общий код (схемы конфигурации, значения по умолчанию) переводит тем же t, что и процесс, в котором он работает
const i18n = createI18n(DEFAULT_LOCALE);

// t без закреплённого языка: каждый вызов берёт текущий язык, поэтому смена языка действует сразу
export const t = i18n.getFixedT(null, NAMESPACES);

export function currentLocale(): Locale {
  return isLocale(i18n.language) ? i18n.language : DEFAULT_LOCALE;
}

export function setLocale(locale: Locale): Promise<unknown> {
  return i18n.changeLanguage(locale);
}

export function intlTag(): string {
  return INTL_TAGS[currentLocale()];
}

// Дата и время в формате языка интерфейса
export function formatDate(date: Date, options?: Intl.DateTimeFormatOptions): string {
  return date.toLocaleString(intlTag(), options);
}

// Экземпляр для react-i18next: провайдер окна подписывается на смену языка
export function i18nInstance(): typeof i18n {
  return i18n;
}

// Время часы:минуты в формате языка интерфейса
export function formatTime(date: Date): string {
  return date.toLocaleTimeString(intlTag(), { hour: '2-digit', minute: '2-digit' });
}

// Переводчик на заданном языке: например, чтобы узнать подписи кнопок, отправленных до смены языка
export function translatorFor(locale: Locale): typeof t {
  return i18n.getFixedT(locale, NAMESPACES);
}
