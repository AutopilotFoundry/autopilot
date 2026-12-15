import type { IterationKind, IterationOutcome, IterationWork, LoopPhase } from '@shared/loop';
import type { ReviewSeverity } from '@shared/project-config';
import type { TaskOrigin } from '@shared/tasks';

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

// Подпись итерации: подзадача, задача, а если её нет (история старого цикла) — что известно об итерации
export function iterationTitle(record: {
  task: string | null;
  kind: IterationKind;
  work: IterationWork | null;
  commits: { repo: string }[];
}): { text: string; known: boolean } {
  if (record.work?.subtask) return { text: record.work.subtask.title, known: true };
  if (record.task) return { text: record.task, known: true };
  if (record.kind === 'plan') return { text: 'Планирование задач', known: false };
  if (record.kind === 'review') return { text: 'Ревью кода', known: false };
  if (record.kind === 'spec') return { text: 'Требования к возможности', known: false };
  if (record.kind === 'acceptance') return { text: 'Приёмка возможности', known: false };
  if (record.kind === 'docs') return { text: 'Сверка документации с кодом', known: false };
  const repos = [...new Set(record.commits.map(commit => commit.repo))];
  return {
    text: repos.length > 0 ? `Коммиты в ${repos.join(', ')}` : 'Задача не записана',
    known: false,
  };
}

// Откуда взялась подзадача: кто её поставил
export const TASK_ORIGIN_LABELS: Record<TaskOrigin, string> = {
  human: 'от человека',
  agent: 'от агента',
  pm: 'из требований ПМ',
  review: 'возврат техревью',
  acceptance: 'возврат ПМ',
  import: 'перенос',
};

// Вид итерации одним словом для «Хода»: подзадача (и кто её поставил), требования, приёмка, техревью задачи и т. д.
export function iterationRole(record: { kind: IterationKind; work: IterationWork | null }): string {
  switch (record.kind) {
    case 'task':
      return record.work?.subtask
        ? `подзадача · ${TASK_ORIGIN_LABELS[record.work.subtask.origin]}`
        : 'задача';
    case 'spec':
      return 'требования ПМ';
    case 'acceptance':
      return 'приёмка ПМ';
    case 'review':
      return record.work ? 'техревью задачи' : 'ревью кода';
    case 'plan':
      return 'планирование';
    case 'docs':
      return 'документация';
  }
}

// Порог находок ревью: общий для «Ревью кода» и техревью задачи
export const SEVERITY_CHOICES: Record<ReviewSeverity, string> = {
  critical: 'Только критичные',
  major: 'Критичные и важные',
  minor: 'Все, включая мелочи',
};
