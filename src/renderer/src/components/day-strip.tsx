import { useEffect, useRef, useState } from 'react';

import type { IterationOutcome, IterationRecord } from '@shared/loop';

import { t } from '../lib/i18n';
import { outcomeMeta, TONE_VAR } from '../lib/vocabulary';

const DAY_MS = 24 * 3_600_000;
const HEIGHT = 34;
const BASE = 24;

// Высота пера над базовой линией по итогу — в тех же пропорциях, что на большой ленте; откат уходит вниз
const LEVEL: Record<IterationOutcome, number> = {
  committed: 18,
  'backlog-updated': 11,
  running: 15,
  empty: 5,
  interrupted: 6,
  'rolled-back': -8,
};

// Сутки работы проекта одной строкой: каждая итерация — ход пера, идущая — с пером на краю «сейчас»
export function DayStrip({ iterations, now }: { iterations: IterationRecord[]; now: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(240);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(120, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const from = now - DAY_MS;
  const x = (ms: number): number => ((Math.min(Math.max(ms, from), now) - from) / DAY_MS) * width;
  const recent = iterations.filter(record => new Date(record.finishedAt ?? now).getTime() >= from);
  const committed = recent.filter(record => record.outcome === 'committed').length;
  const rolledBack = recent.filter(record => record.outcome === 'rolled-back').length;
  const running = recent.find(record => record.outcome === 'running');
  const label =
    recent.length === 0
      ? t('ui:day.none')
      : t('ui:day.summary', { count: recent.length, committed, rolledBack });

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div
        ref={host}
        className="chart-paper relative h-[34px] w-full overflow-hidden rounded border border-line">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={label}
          className="absolute inset-0 block">
          {[6, 12, 18].map(hours => (
            <line
              key={hours}
              x1={(hours / 24) * width}
              x2={(hours / 24) * width}
              y1={2}
              y2={HEIGHT - 2}
              stroke="var(--grid-strong)"
              strokeWidth={1}
            />
          ))}
          <line x1={0} x2={width} y1={BASE} y2={BASE} stroke="var(--line-strong)" strokeWidth={1} />
          {recent.map(record => {
            const x0 = x(new Date(record.startedAt).getTime());
            const x1 = Math.max(x0 + 1.5, x(new Date(record.finishedAt ?? now).getTime()));
            const level = LEVEL[record.outcome];
            const top = BASE - level;
            const color = TONE_VAR[outcomeMeta(record.outcome).tone];
            return (
              <g key={record.id}>
                <rect
                  x={x0}
                  y={Math.min(top, BASE)}
                  width={x1 - x0}
                  height={Math.abs(level)}
                  fill={color}
                  opacity={0.18}
                />
                <path
                  d={`M${x0} ${BASE} L${x0} ${top} L${x1} ${top} L${x1} ${BASE}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={1.4}
                  strokeLinejoin="round"
                />
              </g>
            );
          })}
          {running ? (
            <circle
              cx={width - 3}
              cy={BASE - LEVEL.running}
              r={3}
              fill="var(--ink)"
              className="animate-pulse"
            />
          ) : null}
        </svg>
      </div>
      <p className="truncate text-[11.5px] text-text-3">
        {recent.length === 0 ? (
          t('ui:day.quiet')
        ) : (
          <>
            {t('ui:day.iterations', { count: recent.length })} ·{' '}
            <span className="text-ok">{t('ui:day.done', { count: committed })}</span>
            {rolledBack > 0 ? (
              <span className="text-fail">{t('ui:day.rollbacks', { count: rolledBack })}</span>
            ) : null}
          </>
        )}
      </p>
    </div>
  );
}
