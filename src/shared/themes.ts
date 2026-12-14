// Темы оформления: id хранится в настройках, CSS переключает токены по data-theme. dark — какими рисовать
// системные элементы окна (полосы прокрутки, меню); system — следовать системе
export const THEMES = [
  { id: 'emerald', label: 'Изумруд', about: 'Глубокий зелёный и серебро', scheme: 'dark' },
  { id: 'system', label: 'Как в системе', about: 'Светлая днём, тёмная ночью', scheme: 'system' },
  { id: 'light', label: 'Светлая', about: 'Графит и бумага самописца', scheme: 'light' },
  { id: 'dark', label: 'Тёмная', about: 'Нейтральный графит', scheme: 'dark' },
  { id: 'autopilot', label: 'Огонь', about: 'Тёплый графит и пламя', scheme: 'dark' },
  { id: 'midnight', label: 'Полночь', about: 'Ночное небо и бирюза', scheme: 'dark' },
  { id: 'amethyst', label: 'Аметист', about: 'Фиолетовые сумерки', scheme: 'dark' },
  { id: 'terminal', label: 'Терминал', about: 'Чёрный экран и янтарь', scheme: 'dark' },
  { id: 'parchment', label: 'Пергамент', about: 'Старая бумага и чернила', scheme: 'light' },
  { id: 'sakura', label: 'Сакура', about: 'Утро и розовый цвет', scheme: 'light' },
  { id: 'glacier', label: 'Ледник', about: 'Холодный свет и лёд', scheme: 'light' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export const THEME_IDS = THEMES.map(theme => theme.id);

export function themeScheme(id: ThemeId): 'system' | 'light' | 'dark' {
  return THEMES.find(theme => theme.id === id)?.scheme ?? 'system';
}
