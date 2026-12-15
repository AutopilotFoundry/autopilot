import type { IterationKind, IterationOutcome, LoopPhase } from '@shared/loop';

// Словарь состояний: одни и те же слова и цвета на ленте, в истории, в шапке и в трее

export type Tone = 'ok' | 'fail' | 'warn' | 'plan' | 'idle' | 'ink';

export const OUTCOME: Record<IterationOutcome, { label: string; tone: Tone; hint: string }> = {
  running: { label: 'идёт', tone: 'ink', hint: 'Агент работает над задачей' },
  committed: { label: 'готово', tone: 'ok', hint: 'Проверки зелёные, работа закоммичена' },
  'backlog-updated': { label: 'план', tone: 'plan', hint: 'Агент обновил бэклог без кода' },
  empty: { label: 'пусто', tone: 'idle', hint: 'Сессия не сделала коммитов и не изменила бэклог' },
  'rolled-back': {
    label: 'откат',
    tone: 'fail',
    hint: 'Проверка красная: работа отложена в ветку и stash',
  },
  interrupted: {
    label: 'оборвано',
    tone: 'idle',
    hint: 'Итерация прервана остановкой или закрытием',
  },
};

export const PHASE: Record<LoopPhase, { label: string; tone: Tone }> = {
  stopped: { label: 'Остановлен', tone: 'idle' },
  starting: { label: 'Запускается', tone: 'ink' },
  working: { label: 'Работает', tone: 'ink' },
  verifying: { label: 'Проверка', tone: 'ink' },
  fixing: { label: 'Починка', tone: 'warn' },
  'rolling-back': { label: 'Откат', tone: 'fail' },
  'idle-pause': { label: 'Пауза', tone: 'idle' },
  'fail-pause': { label: 'Пауза после отката', tone: 'warn' },
  'waiting-limit': { label: 'Ждёт лимит', tone: 'warn' },
  'waiting-schedule': { label: 'Ждёт рабочего окна', tone: 'idle' },
  'waiting-power': { label: 'Ждёт зарядки', tone: 'idle' },
  stopping: { label: 'Останавливается', tone: 'fail' },
};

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

// Подпись итерации: задача, а если её нет (история старого цикла) — что известно об итерации
export function iterationTitle(record: {
  task: string | null;
  kind: IterationKind;
  commits: { repo: string }[];
}): { text: string; known: boolean } {
  if (record.task) return { text: record.task, known: true };
  if (record.kind === 'plan') return { text: 'Планирование задач', known: false };
  if (record.kind === 'review') return { text: 'Ревью кода', known: false };
  if (record.kind === 'spec') return { text: 'Требования к возможности', known: false };
  if (record.kind === 'acceptance') return { text: 'Приёмка возможности', known: false };
  const repos = [...new Set(record.commits.map(commit => commit.repo))];
  return {
    text: repos.length > 0 ? `Коммиты в ${repos.join(', ')}` : 'Задача не записана',
    known: false,
  };
}
