import { ChevronRight, TerminalSquare } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { AgentEvent } from '@shared/loop';

import { time } from '../lib/format';
import { t } from '../lib/i18n';

import { MarkdownText } from './markdown-text';
import { ResizeHandle, usePane } from './resizable';
import type { PaneOptions } from './resizable';

// Высота ленты общая для всех экранов: человек настраивает её один раз
const FEED_PANE: PaneOptions = { initial: 560, min: 200, max: 1600 };

// Поток сессии агента: мысли текстом, вызовы инструментов строкой, их вывод свёрнут
// Сколько высоты окна оставить прилипшей ленте под шапкой приложения и ручкой размера
const STICKY_RESERVE = 150;

export function AgentFeed({
  events,
  live,
  emptyText,
  sticky = false,
}: {
  events: AgentEvent[];
  live: boolean;
  emptyText: string;
  // Лента прилипает к верху прокрутки и не выше окна: остаётся на виду, пока листают соседний список
  sticky?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [stick, setStick] = useState(true);
  const pane = usePane('agent.feed', FEED_PANE);

  useLayoutEffect(() => {
    const element = box.current;
    if (element && stick) element.scrollTop = element.scrollHeight;
  }, [events, stick]);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const onScroll = (): void =>
      setStick(element.scrollHeight - element.scrollTop - element.clientHeight < 40);
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => element.removeEventListener('scroll', onScroll);
  }, []);

  if (events.length === 0 && !live) {
    return (
      <p className="rounded-lg border border-dashed border-line px-4 py-3 text-[13px] text-text-3">
        {emptyText}
      </p>
    );
  }
  return (
    <div className={`flex flex-col ${sticky ? 'sticky top-3 z-10' : ''}`}>
      <div
        ref={box}
        className="min-h-[160px] overflow-y-auto overscroll-contain rounded-lg border border-line bg-sunken px-4 py-3"
        style={{
          maxHeight: sticky ? `min(${pane.size}px, calc(100vh - ${STICKY_RESERVE}px))` : pane.size,
        }}
        aria-live={live ? 'polite' : undefined}>
        {events.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-text-3">{emptyText}</p>
        ) : null}
        <ol className="flex flex-col gap-1.5">
          {events.map(event => (
            <li key={`${event.seq}-${event.at}`}>
              <FeedEntry event={event} />
            </li>
          ))}
        </ol>
        {live && events.length > 0 ? (
          <p className="mt-2 flex items-center gap-2 text-[12px] text-ink">
            <span className="size-1.5 animate-pulse rounded-full bg-ink" aria-hidden />
            {t('ui:agentFeed.working')}
          </p>
        ) : null}
      </div>
      <ResizeHandle pane={pane} axis="y" label={t('ui:agentFeed.height')} className="mt-1.5" />
    </div>
  );
}

function FeedEntry({ event }: { event: AgentEvent }) {
  const [open, setOpen] = useState(false);
  switch (event.kind) {
    case 'text':
      return (
        <MarkdownText text={event.text} className="py-1 text-[13px] leading-relaxed text-text" />
      );
    case 'tool':
      return (
        <p className="flex min-w-0 items-baseline gap-2 font-mono text-[12px]">
          <span className="shrink-0 font-semibold text-ink">{event.tool}</span>
          <span className="min-w-0 truncate text-text-2" title={event.text}>
            {event.text}
          </span>
          {event.at ? (
            <span className="ml-auto shrink-0 text-[11px] text-text-3">{time(event.at)}</span>
          ) : null}
        </p>
      );
    case 'tool-result': {
      const first = event.text.split('\n').find(line => line.trim()) ?? '';
      if (!event.text.trim()) return null;
      return (
        <div className="pl-3">
          <button
            type="button"
            onClick={() => setOpen(value => !value)}
            aria-expanded={open}
            className={`flex max-w-full items-center gap-1 text-left font-mono text-[11.5px] ${event.isError ? 'text-fail' : 'text-text-3'} hover:text-text-2`}>
            <ChevronRight
              className={`size-3 shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
              aria-hidden
            />
            <span className="truncate">{first}</span>
          </button>
          {open ? (
            <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-raised p-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-text-2">
              {event.text}
            </pre>
          ) : null}
        </div>
      );
    }
    case 'result':
      return (
        <div
          className={`mt-3 border-t pt-2.5 text-[13px] leading-relaxed ${event.isError ? 'border-fail/40 text-fail' : 'border-line'}`}>
          <p className="mb-1 text-[11.5px] font-medium text-text-3">{t('ui:agentFeed.result')}</p>
          <MarkdownText text={event.text} />
        </div>
      );
    case 'stderr':
      return (
        <pre className="font-mono text-[11.5px] whitespace-pre-wrap text-fail">{event.text}</pre>
      );
    case 'loop':
      return (
        <p className="mt-3 mb-1 flex items-center gap-2 text-[12px] font-semibold text-warn">
          <TerminalSquare className="size-3.5" aria-hidden />
          {event.text}
        </p>
      );
    case 'system':
      return <p className="font-mono text-[11.5px] text-text-3">{event.text}</p>;
  }
}
