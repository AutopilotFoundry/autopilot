import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';

import { currentLocale, i18nInstance, setLocale } from '../lib/i18n';

// Корень языка: событие смены языка из главного процесса переключает переводы, пересобирает дерево (тексты
// вне хуков тоже обновляются) и перечитывает данные, в которых главный процесс уже составил текст
export function LocaleRoot({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [locale, setRootLocale] = useState(currentLocale());

  useEffect(
    () =>
      window.loop.subscribe(event => {
        if (event.type !== 'locale' || event.locale === currentLocale()) return;
        void setLocale(event.locale).then(() => {
          setRootLocale(event.locale);
          void client.invalidateQueries();
        });
      }),
    [client],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  return (
    <I18nextProvider i18n={i18nInstance()} key={locale}>
      {children}
    </I18nextProvider>
  );
}
