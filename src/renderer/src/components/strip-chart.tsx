import { useEffect, useMemo, useRef, useState } from 'react';

import type { IterationOutcome, IterationRecord } from '@shared/loop';

import { duration, time } from '../lib/format';
import { t } from '../lib/i18n';
import { iterationTitle, outcomeMeta, TONE_VAR } from '../lib/vocabulary';

const PAD_X = 12;

// Полная лента — с осью времени, полоска — без подписей: ось видна во всплывающей подсказке
const SIZES = {
  full: { height: 148, axis: 22, base: 92, scale: 1 },
  compact: { height: 44, axis: 0, base: 32, scale: 0.4 },
} as const;

// Высота пера над базовой линией по итогу: откат уходит вниз, остальное поднимается
const LEVEL: Record<IterationOutcome, number> = {
  committed: 70,
  'backlog-updated': 44,
  running: 58,
  empty: 18,
  interrupted: 24,
  'rolled-back': -26,
};

const SERIES_GAP_MS = 3 * 3_600_000;

// Наименьшее окно, в которое помещается последняя серия работы — итерации без перерыва дольше трёх часов.
// Старая история не растягивает ленту: её видно, если выбрать окно шире
export function fittingWindow(iterations: IterationRecord[], now: number): number {
  const starts = iterations
    .map(record => new Date(record.startedAt).getTime())
    .sort((a, b) => b - a);
  let oldest = starts[0] ?? now;
  for (const start of starts) {
    if (oldest - start > SERIES_GAP_MS) break;
    oldest = start;
  }
  const spanHours = (now - oldest) / 3_600_000;
  return CHART_WINDOWS.find(option => option.hours >= spanHours)?.hours ?? 72;
}

export const CHART_WINDOWS = [
  { hours: 6, key: 'ui:chart.h6' },
  { hours: 12, key: 'ui:chart.h12' },
  { hours: 24, key: 'ui:chart.h24' },
  { hours: 72, key: 'ui:chart.h72' },
] as const;

function tickStep(hours: number): number {
  if (hours <= 6) return 1;
  if (hours <= 12) return 2;
  if (hours <= 24) return 3;
  return 12;
}

interface Placed {
  record: IterationRecord;
  x0: number;
  x1: number;
  level: number;
  color: string;
}

// Лента самописца: каждая итерация — ход пера от базовой линии; ширина — длительность, высота и цвет — итог
export function StripChart({
  iterations,
  hours,
  now,
  selectedId,
  onSelect,
  compact = false,
}: {
  iterations: IterationRecord[];
  hours: number;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  compact?: boolean;
}) {
  const { height: HEIGHT, axis: AXIS, base: BASE, scale } = compact ? SIZES.compact : SIZES.full;
  const top0 = compact ? 2 : 6;
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<Placed | null>(null);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(320, Math.floor(entry.contentRect.width)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const from = now - hours * 3_600_000;
  const span = width - PAD_X * 2;
  const x = (ms: number): number => PAD_X + ((ms - from) / (now - from)) * span;

  const placed = useMemo<Placed[]>(() => {
    const result: Placed[] = [];
    for (const record of iterations) {
      const start = new Date(record.startedAt).getTime();
      const end = record.finishedAt ? new Date(record.finishedAt).getTime() : now;
      if (end < from) continue;
      // Отметка отступает на 1 px с каждой стороны: соседние итерации не сливаются в сплошной блок
      const x0 = PAD_X + ((Math.max(start, from) - from) / (now - from)) * span + 1;
      const x1 = Math.max(x0 + 2, PAD_X + ((Math.min(end, now) - from) / (now - from)) * span - 1);
      result.push({
        record,
        x0,
        x1,
        level: LEVEL[record.outcome] * scale,
        color: TONE_VAR[outcomeMeta(record.outcome).tone],
      });
    }
    return result.sort((a, b) => a.x0 - b.x0);
  }, [iterations, from, now, span, scale]);

  const ticks = useMemo(() => {
    const step = tickStep(hours) * 3_600_000;
    const first = Math.ceil(from / step) * step;
    const list: number[] = [];
    for (let t = first; t <= now; t += step) list.push(t);
    return list;
  }, [from, now, hours]);

  const running = placed.find(entry => entry.record.outcome === 'running');

  return (
    // SVG вынесен из потока: ширину ленты задаёт контейнер, а не нарисованная лента
    <div ref={host} className="relative w-full min-w-0 select-none" style={{ height: HEIGHT }}>
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={t('ui:chart.label', { hours, count: placed.length })}
        className="absolute inset-0 block">
        <defs>
          <pattern
            id="strip-hatch"
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)">
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="5"
              stroke="var(--idle)"
              strokeWidth="1.2"
              opacity="0.55"
            />
          </pattern>
        </defs>
        {ticks.map(tick => (
          <g key={tick}>
            <line
              x1={x(tick)}
              x2={x(tick)}
              y1={top0}
              y2={HEIGHT - AXIS}
              stroke="var(--grid-strong)"
              strokeWidth={1}
            />
            {compact ? null : (
              <text
                x={x(tick)}
                y={HEIGHT - 6}
                textAnchor="middle"
                className="fill-text-3 font-mono text-[10.5px]">
                {time(new Date(tick).toISOString())}
              </text>
            )}
          </g>
        ))}
        <line
          x1={PAD_X}
          x2={width - PAD_X}
          y1={BASE}
          y2={BASE}
          stroke="var(--line-strong)"
          strokeWidth={1.25}
        />
        {placed.map(entry => {
          const top = BASE - entry.level;
          const selected = entry.record.id === selectedId;
          // Полный цвет — только у выбранной и идущей итерации, остальные приглушены
          const emphasis = selected || entry.record.outcome === 'running' ? 1 : 0.45;
          const fill = entry.record.outcome === 'interrupted' ? 'url(#strip-hatch)' : entry.color;
          return (
            <g
              key={entry.record.id}
              opacity={emphasis}
              className="cursor-pointer"
              onMouseEnter={() => setHover(entry)}
              onMouseLeave={() =>
                setHover(current => (current?.record.id === entry.record.id ? null : current))
              }
              onClick={() => onSelect(entry.record.id)}>
              <rect
                x={entry.x0}
                y={Math.min(top, BASE)}
                width={entry.x1 - entry.x0}
                height={Math.abs(entry.level)}
                fill={fill}
                opacity={entry.record.outcome === 'interrupted' ? 1 : selected ? 0.32 : 0.16}
              />
              <path
                d={`M${entry.x0} ${BASE} L${entry.x0} ${top} L${entry.x1} ${top} L${entry.x1} ${BASE}`}
                fill="none"
                stroke={entry.color}
                strokeWidth={selected ? 2.6 : 1.7}
                strokeLinejoin="round"
              />
              <rect
                x={entry.x0 - 2}
                y={top0}
                width={entry.x1 - entry.x0 + 4}
                height={HEIGHT - AXIS - top0}
                fill="transparent"
              />
            </g>
          );
        })}
        {running ? (
          <g aria-hidden>
            <line
              x1={running.x1}
              x2={running.x1}
              y1={top0}
              y2={HEIGHT - AXIS}
              stroke="var(--ink)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
            <circle
              cx={running.x1}
              cy={BASE - running.level}
              r={compact ? 3.5 : 4.5}
              fill="var(--ink)"
              className="animate-pulse"
            />
          </g>
        ) : (
          <line
            x1={width - PAD_X}
            x2={width - PAD_X}
            y1={top0}
            y2={HEIGHT - AXIS}
            stroke="var(--line-strong)"
            strokeWidth={1}
            strokeDasharray="2 3"
            aria-hidden
          />
        )}
      </svg>
      {hover ? (
        <div
          className="pointer-events-none absolute z-10 w-max max-w-[320px] -translate-x-1/2 rounded-md border border-line bg-raised px-3 py-2 text-[12.5px] shadow-pop"
          style={{
            top: compact ? HEIGHT + 4 : 4,
            left: Math.min(Math.max((hover.x0 + hover.x1) / 2, 150), width - 150),
          }}>
          <p className="font-semibold">
            {t('ui:number', { number: hover.record.number })} ·{' '}
            <span style={{ color: hover.color }}>{outcomeMeta(hover.record.outcome).label}</span>
          </p>
          <p className="mt-0.5 line-clamp-2 text-text-2">{iterationTitle(hover.record).text}</p>
          <p className="mt-1 font-mono text-[11px] text-text-3">
            {time(hover.record.startedAt)} ·{' '}
            {duration(
              (hover.record.finishedAt ? new Date(hover.record.finishedAt).getTime() : now) -
                new Date(hover.record.startedAt).getTime(),
            )}
          </p>
        </div>
      ) : null}
    </div>
  );
}
