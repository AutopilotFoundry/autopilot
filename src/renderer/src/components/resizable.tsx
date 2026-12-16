import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent, ReactNode } from 'react';

import { t } from '../lib/i18n';

// Размер панели — удобство одного зрителя: хранится в localStorage окна, без него панели просто берут размер по умолчанию
const STORAGE_PREFIX = 'autopilot.pane.';
const KEY_STEP = 16;

export interface PaneOptions {
  initial: number;
  min: number;
  max: number;
  // Утянутая к краю дальше половины минимума панель сворачивается
  collapsible?: boolean;
  // Свёрнута, пока человек её не развернул: так начинают панели, которые не должны мешать
  startCollapsed?: boolean;
}

export interface Pane {
  size: number;
  collapsed: boolean;
  options: PaneOptions;
  resize: (size: number) => void;
  setCollapsed: (collapsed: boolean) => void;
  toggle: () => void;
  reset: () => void;
}

interface Stored {
  size: number;
  collapsed: boolean;
}

function read(key: string, options: PaneOptions): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return { size: options.initial, collapsed: options.startCollapsed === true };
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('size' in parsed) ||
      !('collapsed' in parsed)
    )
      return { size: options.initial, collapsed: false };
    const size = typeof parsed.size === 'number' ? clamp(parsed.size, options) : options.initial;
    return {
      size,
      collapsed: options.collapsible === true && parsed.collapsed === true,
    };
  } catch {
    return { size: options.initial, collapsed: false };
  }
}

function clamp(size: number, options: PaneOptions): number {
  return Math.round(Math.min(options.max, Math.max(options.min, size)));
}

export function usePane(key: string, options: PaneOptions): Pane {
  const [state, setState] = useState<Stored>(() => read(key, options));
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(state));
    } catch {
      // Хранилище недоступно: размер просто не переживёт перезапуск
    }
  }, [key, state]);
  const resize = useCallback(
    (size: number) => setState({ size: clamp(size, options), collapsed: false }),
    [options],
  );
  const setCollapsed = useCallback(
    (collapsed: boolean) =>
      setState(current => ({
        ...current,
        collapsed: options.collapsible === true && collapsed,
      })),
    [options],
  );
  const toggle = useCallback(
    () =>
      setState(current => ({
        ...current,
        collapsed: options.collapsible === true && !current.collapsed,
      })),
    [options],
  );
  const reset = useCallback(() => setState({ size: options.initial, collapsed: false }), [options]);
  return {
    size: state.size,
    collapsed: state.collapsed,
    options,
    resize,
    setCollapsed,
    toggle,
    reset,
  };
}

// Граница панели: тянется мышью, двойной клик возвращает размер по умолчанию, стрелки двигают с клавиатуры, Enter сворачивает.
// grow — куда двигать мышь, чтобы панель росла: 1 — вправо или вниз (панель слева или сверху), -1 — наоборот
export function ResizeHandle({
  pane,
  label,
  axis = 'x',
  grow = 1,
  className = '',
}: {
  pane: Pane;
  label: string;
  axis?: 'x' | 'y';
  grow?: 1 | -1;
  className?: string;
}) {
  const drag = useRef<{ start: number; size: number } | null>(null);
  const [active, setActive] = useState(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      start: axis === 'x' ? event.clientX : event.clientY,
      size: pane.collapsed ? 0 : pane.size,
    };
    setActive(true);
    document.body.dataset.resizing = axis;
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    const current = drag.current;
    if (!current) return;
    const raw =
      current.size + ((axis === 'x' ? event.clientX : event.clientY) - current.start) * grow;
    if (pane.options.collapsible && raw < pane.options.min / 2) pane.setCollapsed(true);
    else pane.resize(raw);
  };
  const finish = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return;
    drag.current = null;
    setActive(false);
    delete document.body.dataset.resizing;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const back = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
    const forward = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
    if (event.key === 'Enter' && pane.options.collapsible) pane.toggle();
    else if (event.key === back) pane.resize(pane.size - KEY_STEP * grow);
    else if (event.key === forward) pane.resize(pane.size + KEY_STEP * grow);
    else if (event.key === 'Home') pane.reset();
    else return;
    event.preventDefault();
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-valuemin={pane.options.min}
      aria-valuemax={pane.options.max}
      aria-valuenow={pane.collapsed ? 0 : pane.size}
      tabIndex={0}
      title={t(pane.options.collapsible ? 'ui:resizeCollapsible' : 'ui:resize', { label })}
      data-active={active || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={pane.reset}
      onKeyDown={onKeyDown}
      className={`no-drag group relative z-10 shrink-0 touch-none outline-none ${axis === 'x' ? 'w-0 cursor-col-resize' : 'h-0 cursor-row-resize'} ${className}`}>
      {/* Зона захвата шире видимой линии: в тонкую линию трудно попасть мышью */}
      <span
        className={`absolute ${axis === 'x' ? '-inset-x-1.5 inset-y-0' : '-inset-y-1.5 inset-x-0'}`}
        aria-hidden
      />
      <span
        className={`pointer-events-none absolute bg-ink opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-100 group-data-[active]:opacity-100 ${axis === 'x' ? 'inset-y-0 -left-px w-0.5' : 'inset-x-0 -top-px h-0.5'}`}
        aria-hidden
      />
    </div>
  );
}

// Две колонки с границей: боковая слева, основная справа. От ширины lg и выше граница тянется и боковая сворачивается,
// на узком окне колонки встают друг под другом, как раньше
export function SplitView({
  pane,
  label,
  restoreLabel,
  side,
  children,
  className = '',
  sideClassName = '',
}: {
  pane: Pane;
  label: string;
  restoreLabel: string;
  side: ReactNode;
  children: ReactNode;
  className?: string;
  sideClassName?: string;
}) {
  const style: CSSProperties & Record<'--pane', string> = {
    '--pane': `${pane.size}px`,
  };
  return (
    <div className={`flex flex-col gap-6 lg:flex-row lg:gap-0 ${className}`} style={style}>
      {pane.collapsed ? (
        <button
          type="button"
          onClick={pane.toggle}
          title={restoreLabel}
          className="hidden shrink-0 items-start justify-center rounded-md border border-line bg-raised px-1.5 py-3 text-text-3 transition-colors hover:border-line-strong hover:text-text lg:flex">
          <span className="text-[12px] font-medium [writing-mode:vertical-rl]">
            {restoreLabel} ›
          </span>
        </button>
      ) : null}
      <div
        className={`min-w-0 lg:w-[var(--pane)] lg:shrink-0 ${pane.collapsed ? 'lg:hidden' : ''} ${sideClassName}`}>
        {side}
      </div>
      <ResizeHandle pane={pane} label={label} className="mx-4 hidden self-stretch lg:block" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
