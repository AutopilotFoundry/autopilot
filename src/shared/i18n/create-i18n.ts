import { createInstance } from 'i18next';
import type { i18n } from 'i18next';

import { DEFAULT_LOCALE } from './locale';
import type { Locale } from './locale';
import { DEFAULT_NAMESPACE, NAMESPACES, RESOURCES } from './resources';

// Экземпляр i18next для главного процесса и окна: словари вшиты в сборку, поэтому инициализация синхронная
// и перевод доступен с первой строки. Подстановки не экранируются: React экранирует сам, а Telegram и
// уведомления экранируют свои значения при сборке сообщения
export function createI18n(locale: Locale): i18n {
  const instance = createInstance();
  void instance.init({
    resources: RESOURCES,
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    ns: [...NAMESPACES],
    defaultNS: DEFAULT_NAMESPACE,
    initAsync: false,
    interpolation: { escapeValue: false },
    returnNull: false,
  });
  return instance;
}
