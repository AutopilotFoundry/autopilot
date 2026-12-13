import { useEffect } from 'react';

import { useSettings } from './queries';

// Тема из настроек приложения ставится на корень документа: CSS переключает токены по data-theme.
// «Как в системе» снимает атрибут, и работает медиазапрос prefers-color-scheme
export function useTheme(): void {
  const settings = useSettings();
  const theme = settings.data?.theme;
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
  }, [theme]);
}
