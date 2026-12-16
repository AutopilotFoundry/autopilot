import type { IterationOutcome, LoopPhase } from '@shared/loop';
import type { ReviewSeverity } from '@shared/project-config';

import { t } from './i18n';

export { iterationRole, iterationTitle, originLabel } from '@shared/iteration-labels';

// Словарь состояний: одни и те же слова и цвета на ленте, в истории, в шапке и в трее

export type Tone = 'ok' | 'fail' | 'warn' | 'plan' | 'idle' | 'ink';

const OUTCOME_TONE: Record<IterationOutcome, Tone> = {
  running: 'ink',
  committed: 'ok',
  'backlog-updated': 'plan',
  empty: 'idle',
  'rolled-back': 'fail',
  interrupted: 'idle',
};

const PHASE_TONE: Record<LoopPhase, Tone> = {
  stopped: 'idle',
  starting: 'ink',
  working: 'ink',
  verifying: 'ink',
  fixing: 'warn',
  'rolling-back': 'fail',
  'idle-pause': 'idle',
  'fail-pause': 'warn',
  'waiting-limit': 'warn',
  'waiting-schedule': 'idle',
  'waiting-power': 'idle',
  'waiting-check': 'warn',
  stopping: 'fail',
};

export function outcomeMeta(outcome: IterationOutcome): {
  label: string;
  tone: Tone;
  hint: string;
} {
  return {
    label: t(`loop:outcome.${outcome}.label`),
    tone: OUTCOME_TONE[outcome],
    hint: t(`loop:outcome.${outcome}.hint`),
  };
}

export function phaseMeta(phase: LoopPhase): { label: string; tone: Tone } {
  return { label: t(`loop:phase.${phase}`), tone: PHASE_TONE[phase] };
}

export const TONE_TEXT: Record<Tone, string> = {
  ok: 'text-ok',
  fail: 'text-fail',
  warn: 'text-warn',
  plan: 'text-plan',
  idle: 'text-text-3',
  ink: 'text-ink',
};

export const TONE_SOFT: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  fail: 'bg-fail-soft text-fail',
  warn: 'bg-warn-soft text-warn',
  plan: 'bg-plan-soft text-plan',
  idle: 'bg-idle-soft text-text-2',
  ink: 'bg-ink-soft text-ink',
};

export const TONE_VAR: Record<Tone, string> = {
  ok: 'var(--ok)',
  fail: 'var(--fail)',
  warn: 'var(--warn)',
  plan: 'var(--plan)',
  idle: 'var(--idle)',
  ink: 'var(--ink)',
};

export function isBusy(phase: LoopPhase): boolean {
  return (
    phase === 'starting' ||
    phase === 'working' ||
    phase === 'verifying' ||
    phase === 'fixing' ||
    phase === 'rolling-back'
  );
}

// Порог находок ревью: общий для «Ревью кода» и техревью задачи
export function severityLabel(severity: ReviewSeverity): string {
  return t(`loop:severity.${severity}`);
}
