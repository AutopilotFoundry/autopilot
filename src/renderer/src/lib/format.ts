import { intlTag, t } from './i18n';

// Форматы зависят от языка интерфейса: смена языка пересобирает дерево, и следующий вызов берёт новый тег
function timeFormat(): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(intlTag(), { hour: '2-digit', minute: '2-digit' });
}

export function time(iso: string): string {
  return timeFormat().format(new Date(iso));
}

export function dateTime(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString())
    return t('common:format.today', { time: timeFormat().format(date) });
  return new Intl.DateTimeFormat(intlTag(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return t('common:format.underMinute');
  if (minutes < 60) return t('common:format.minutes', { minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0
    ? t('common:format.hours', { hours })
    : t('common:format.hoursMinutes', { hours, minutes: rest });
}

export function between(startIso: string, endIso: string | null, now: number): string {
  return duration((endIso ? new Date(endIso).getTime() : now) - new Date(startIso).getTime());
}

// Расход меньше цента не превращается в «0,00 $»
export function usd(value: number): string {
  const money = new Intl.NumberFormat(intlTag(), {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  });
  if (value > 0 && value < 0.01) return `< ${money.format(0.01)}`;
  return money.format(value);
}

export function shortPath(path: string): string {
  return path.replace(/^\/(Users|home)\/[^/]+/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~');
}
