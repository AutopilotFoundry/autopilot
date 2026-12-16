import { ChevronDown, ChevronUp, ScrollText } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { LoopLogLine } from '@shared/loop';

import { time } from '../lib/format';
import { t } from '../lib/i18n';
import { useLoopLog } from '../lib/queries';
import { MOD_LABEL } from '../lib/use-shortcuts';

import { ResizeHandle, usePane } from './resizable';
import type { PaneOptions } from './resizable';

const DOCK: PaneOptions = {
  initial: 260,
  min: 120,
  max: 720,
  collapsible: true,
  startCollapsed: true,
};

const LEVEL_CLASS: Record<LoopLogLine['level'], string> = {
  info: 'text-text-2',
  warn: 'text-warn',
  error: 'text-fail',
};

// Журнал цикла — нижняя панель проекта, как консоль: свёрнутой показывает последнюю строку и не мешает,
// развёрнутая тянется по высоте, ⌘J переключает. Новые строки прокручиваются, пока человек не ушёл листать вверх
export function JournalDock({ projectId }: { projectId: string }) {
  const log = useLoopLog(projectId);
  const pane = usePane('journal.dock', DOCK);
  const { toggle } = pane;
  const box = useRef<HTMLOListElement>(null);
  const [stick, setStick] = useState(true);
  const lines = log.data ?? [];
  const last = lines.at(-1);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'j' || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);

  useLayoutEffect(() => {
    const element = box.current;
    if (element && stick) element.scrollTop = element.scrollHeight;
  }, [log.data, stick, pane.collapsed]);

  const bar = (
    <button
      type="button"
      onClick={toggle}
      aria-expanded={!pane.collapsed}
      title={t('ui:journal.title', { shortcut: `${MOD_LABEL}J` })}
      className="flex h-8 w-full shrink-0 items-center gap-2.5 px-4 text-left text-[12px] text-text-3 transition-colors hover:bg-surface hover:text-text-2">
      <ScrollText className="size-3.5 shrink-0" aria-hidden />
      <span className="shrink-0 font-medium text-text-2">{t('ui:journal.label')}</span>
      {pane.collapsed && last ? (
        <span className={`min-w-0 flex-1 truncate font-mono ${LEVEL_CLASS[last.level]}`}>
          <span className="text-text-3 tabular">{time(last.at)}</span> {last.text}
        </span>
      ) : (
        <span className="flex-1" />
      )}
      <kbd className="shrink-0 font-mono text-[11px]">{MOD_LABEL}J</kbd>
      {pane.collapsed ? (
        <ChevronUp className="size-3.5 shrink-0" aria-hidden />
      ) : (
        <ChevronDown className="size-3.5 shrink-0" aria-hidden />
      )}
    </button>
  );

  if (pane.collapsed) return <div className="shrink-0 border-t border-line bg-housing">{bar}</div>;
  return (
    <div
      className="flex shrink-0 flex-col border-t border-line bg-housing"
      style={{ height: pane.size }}>
      <ResizeHandle pane={pane} axis="y" grow={-1} label={t('ui:journal.height')} />
      {bar}
      <ol
        ref={box}
        onScroll={event => {
          const element = event.currentTarget;
          setStick(element.scrollHeight - element.scrollTop - element.clientHeight < 40);
        }}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-2 font-mono text-[12px] leading-[1.7]"
        aria-live="polite">
        {lines.length === 0 ? <li className="text-text-3">{t('ui:journal.empty')}</li> : null}
        {lines.map((line, index) => (
          <li key={`${line.at}-${index}`} className="flex gap-3">
            <span className="shrink-0 text-text-3 tabular">{time(line.at)}</span>
            <span className={`whitespace-pre-wrap ${LEVEL_CLASS[line.level]}`}>{line.text}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
