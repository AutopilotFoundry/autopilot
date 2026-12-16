import { useEffect, useRef, useState } from 'react';

import { t } from '../lib/i18n';

const REVEAL_STEP = 50;
// Следующая порция грузится заранее, пока до конца списка ещё полэкрана: прокрутка не упирается в пустоту
const PREFETCH_MARGIN = '600px 0px';

// Порции уже загруженного списка: длинный массив не рисуется целиком, следующие элементы добавляются при прокрутке.
// Смена набора (другой фильтр или проект) начинает снова с первой порции
export function useRevealed<T>(
  items: readonly T[],
  resetKey: unknown = null,
  step = REVEAL_STEP,
): { visible: readonly T[]; hasMore: boolean; more: () => void } {
  const [count, setCount] = useState(step);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setCount(step);
  }
  return {
    visible: items.slice(0, count),
    hasMore: items.length > count,
    more: () => setCount(current => current + step),
  };
}

// Конец списка: попав в зону видимости, просит следующую порцию. Кнопка — запасной путь для клавиатуры
// и для случая, когда список короче окна и прокручивать нечего
export function LoadMore({
  hasMore,
  loading = false,
  onMore,
  className = '',
}: {
  hasMore: boolean;
  loading?: boolean;
  onMore: () => void;
  className?: string;
}) {
  const sentinel = useRef<HTMLDivElement>(null);
  const request = useRef(onMore);
  useEffect(() => {
    request.current = onMore;
  }, [onMore]);

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasMore || loading) return;
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) request.current();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore, loading]);

  if (!hasMore && !loading) return null;
  return (
    <div ref={sentinel} className={`flex justify-center py-2 ${className}`}>
      {loading ? (
        <span className="flex items-center gap-2 text-[12px] text-text-3" role="status">
          <span className="size-1.5 animate-pulse rounded-full bg-ink" aria-hidden />
          {t('ui:loading')}
        </span>
      ) : (
        <button
          type="button"
          onClick={onMore}
          className="rounded px-2 py-1 text-[12px] text-text-3 transition-colors hover:bg-surface hover:text-text">
          {t('ui:showMore')}
        </button>
      )}
    </div>
  );
}
