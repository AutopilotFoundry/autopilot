import {
  BadgeCheck,
  BookOpen,
  ClipboardList,
  Compass,
  GitMerge,
  Hammer,
  ScanSearch,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import { kindLabel } from '@shared/iteration-labels';
import type { IterationKind, IterationOutcome, LoopPhase } from '@shared/loop';

import { outcomeMeta, phaseMeta, TONE_SOFT, TONE_VAR } from '../lib/vocabulary';

// Отметка итога: форма кодирует итог так же, как цвет, чтобы различать без цвета
export function OutcomeMark({ outcome, size = 12 }: { outcome: IterationOutcome; size?: number }) {
  const color = TONE_VAR[outcomeMeta(outcome).tone];
  const half = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden
      className="shrink-0">
      {outcome === 'committed' ? (
        <rect x={half - 2} y={1} width={4} height={size - 2} rx={1} fill={color} />
      ) : null}
      {outcome === 'rolled-back' ? (
        <path d={`M${half} ${size - 1} L${size - 1} 2 L1 2 Z`} fill={color} />
      ) : null}
      {outcome === 'backlog-updated' ? (
        <rect
          x={1.5}
          y={1.5}
          width={size - 3}
          height={size - 3}
          rx={1.5}
          transform={`rotate(45 ${half} ${half})`}
          fill="none"
          stroke={color}
          strokeWidth={1.8}
        />
      ) : null}
      {outcome === 'empty' ? (
        <circle cx={half} cy={half} r={half - 1.5} fill="none" stroke={color} strokeWidth={1.6} />
      ) : null}
      {outcome === 'interrupted' ? (
        <path
          d={`M2 2 L${size - 2} ${size - 2} M${size - 2} 2 L2 ${size - 2}`}
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      ) : null}
      {outcome === 'running' ? (
        <circle cx={half} cy={half} r={half - 1} fill={color} className="animate-pulse" />
      ) : null}
    </svg>
  );
}

export function OutcomeBadge({ outcome }: { outcome: IterationOutcome }) {
  const meta = outcomeMeta(outcome);
  return (
    <span
      title={meta.hint}
      className={`inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium ${TONE_SOFT[meta.tone]}`}>
      <OutcomeMark outcome={outcome} size={10} />
      {meta.label}
    </span>
  );
}

export function PhaseDot({ phase, className = '' }: { phase: LoopPhase; className?: string }) {
  const meta = phaseMeta(phase);
  const live = phase !== 'stopped' && phase !== 'idle-pause';
  return (
    <span className={`relative inline-flex size-2.5 shrink-0 ${className}`} aria-hidden>
      {live ? (
        <span
          className="absolute inset-0 animate-ping rounded-full opacity-40"
          style={{ background: TONE_VAR[meta.tone] }}
        />
      ) : null}
      <span
        className="relative size-2.5 rounded-full"
        style={{
          background: phase === 'stopped' ? 'transparent' : TONE_VAR[meta.tone],
          boxShadow: phase === 'stopped' ? `inset 0 0 0 1.5px ${TONE_VAR[meta.tone]}` : undefined,
        }}
      />
    </span>
  );
}

// Вид итерации иконкой: работа над задачей, требования и приёмка продакт-менеджера, ревью, планирование,
// документация, слияние ветки. Тот же набор, что значки в Telegram (KIND_EMOJI)
const KIND_ICONS: Record<IterationKind, LucideIcon> = {
  task: Hammer,
  spec: ClipboardList,
  acceptance: BadgeCheck,
  review: ScanSearch,
  plan: Compass,
  docs: BookOpen,
  merge: GitMerge,
};

// Цвет вида работы: постоянный оттенок на всех темах, чтобы вид узнавался с первого взгляда. Итог задачи
// цвет вида не меняет — его несёт фигура в углу
const KIND_COLORS: Record<IterationKind, string> = {
  task: '#3b82f6',
  spec: '#a855f7',
  acceptance: '#14b8a6',
  review: '#f59e0b',
  plan: '#ec4899',
  docs: '#64748b',
  merge: '#22c55e',
};

// Отметка итерации в списке: иконка и её цвет — вид работы, фигура в углу — итог формой и цветом
export function KindMark({
  kind,
  outcome,
  size = 16,
}: {
  kind: IterationKind;
  outcome: IterationOutcome;
  size?: number;
}) {
  const Icon = KIND_ICONS[kind];
  const meta = outcomeMeta(outcome);
  return (
    <span
      className="relative inline-flex shrink-0"
      style={{ width: size, height: size }}
      title={`${kindLabel(kind)} · ${meta.label}`}>
      <Icon
        aria-hidden
        className={outcome === 'running' ? 'animate-pulse' : undefined}
        style={{ width: size, height: size, color: KIND_COLORS[kind] }}
        strokeWidth={2}
      />
      <span className="absolute -right-1 -bottom-1 rounded-full bg-surface p-px">
        <OutcomeMark outcome={outcome} size={7} />
      </span>
    </span>
  );
}
