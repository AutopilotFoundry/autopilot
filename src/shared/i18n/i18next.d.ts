import 'i18next';

import type { DEFAULT_NAMESPACE, Resources } from './resources';

// Ключи перевода проверяются типами: t('несуществующий.ключ') не скомпилируется
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: typeof DEFAULT_NAMESPACE;
    resources: Resources;
    returnNull: false;
  }
}
