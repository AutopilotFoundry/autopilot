import { ChevronLeft, ChevronRight } from 'lucide-react';

import { t } from '../lib/i18n';

// Страницы списка: стрелки, номера с пропусками и размер страницы. Список не растёт бесконечно,
// поэтому всё, что ниже него на экране, остаётся досягаемым
export function Pagination({
  page,
  total,
  size,
  sizes = [25, 50, 100],
  onPage,
  onSize,
  className = '',
}: {
  page: number;
  total: number;
  size: number;
  sizes?: number[];
  onPage: (page: number) => void;
  onSize?: (size: number) => void;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (total <= Math.min(size, ...sizes)) return null;
  const item =
    'inline-flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-[12px] tabular transition-colors';
  return (
    <nav
      aria-label={t('ui:pagination.pages')}
      className={`flex items-center justify-between gap-2 px-2.5 py-2 ${className}`}>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          aria-label={t('ui:pagination.prev')}
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
          className={`${item} text-text-2 hover:bg-surface hover:text-text disabled:opacity-30`}>
          <ChevronLeft className="size-3.5" aria-hidden />
        </button>
        {pageNumbers(page, pages).map((number, index) =>
          number === null ? (
            <span key={`gap-${index}`} className="px-1 text-[12px] text-text-3">
              …
            </span>
          ) : (
            <button
              key={number}
              type="button"
              aria-current={number === page ? 'page' : undefined}
              onClick={() => onPage(number)}
              className={`${item} text-text-2 hover:bg-surface hover:text-text aria-[current]:bg-sunken aria-[current]:font-medium aria-[current]:text-text`}>
              {number + 1}
            </button>
          ),
        )}
        <button
          type="button"
          aria-label={t('ui:pagination.next')}
          disabled={page >= pages - 1}
          onClick={() => onPage(page + 1)}
          className={`${item} text-text-2 hover:bg-surface hover:text-text disabled:opacity-30`}>
          <ChevronRight className="size-3.5" aria-hidden />
        </button>
      </div>
      {onSize ? (
        <label className="flex items-center gap-1.5 text-[12px] text-text-3">
          {t('ui:pagination.per')}
          <select
            value={size}
            onChange={event => onSize(Number(event.target.value))}
            className="rounded border border-line bg-sunken px-1 py-0.5 text-[12px] text-text-2">
            {sizes.map(option => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </nav>
  );
}

// Номера вокруг текущей, первая и последняя; null — пропуск
function pageNumbers(page: number, pages: number): (number | null)[] {
  const shown = new Set(
    [0, pages - 1, page - 1, page, page + 1].filter(number => number >= 0 && number < pages),
  );
  const sorted = [...shown].sort((a, b) => a - b);
  return sorted.flatMap((number, index) => {
    const previous = sorted[index - 1];
    return previous !== undefined && number - previous > 1 ? [null, number] : [number];
  });
}
