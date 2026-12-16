// Темы оформления: id хранится в настройках, CSS переключает токены по data-theme. scheme — какими рисовать
// системные элементы окна (полосы прокрутки, меню); system — следовать системе. Названия — в словаре settings
export const THEMES = [
  { id: 'system', scheme: 'system' },
  { id: 'emerald', scheme: 'dark' },
  { id: 'light', scheme: 'light' },
  { id: 'dark', scheme: 'dark' },
  { id: 'autopilot', scheme: 'dark' },
  { id: 'midnight', scheme: 'dark' },
  { id: 'amethyst', scheme: 'dark' },
  { id: 'terminal', scheme: 'dark' },
  { id: 'parchment', scheme: 'light' },
  { id: 'sakura', scheme: 'light' },
  { id: 'glacier', scheme: 'light' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export const THEME_IDS = THEMES.map(theme => theme.id);

export function themeScheme(id: ThemeId): 'system' | 'light' | 'dark' {
  return THEMES.find(theme => theme.id === id)?.scheme ?? 'system';
}
