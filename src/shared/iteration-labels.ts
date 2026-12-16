import { t } from './i18n/instance';
import type { IterationKind, IterationWork } from './loop';
import type { TaskOrigin } from './tasks';

// Подписи итераций для окна, трея и Telegram: одни и те же слова на языке интерфейса

// Подпись итерации: подзадача, задача, а если её нет (история старого цикла) — что известно об итерации
export function iterationTitle(record: {
  task: string | null;
  kind: IterationKind;
  work: IterationWork | null;
  commits: { repo: string }[];
}): { text: string; known: boolean } {
  if (record.work?.subtask) return { text: record.work.subtask.title, known: true };
  if (record.task) return { text: record.task, known: true };
  if (record.kind !== 'task')
    return { text: t(`loop:iterationTitle.${record.kind}`), known: false };
  const repos = [...new Set(record.commits.map(commit => commit.repo))];
  return {
    text:
      repos.length > 0
        ? t('loop:iterationTitle.commitsIn', { repos: repos.join(', ') })
        : t('loop:iterationTitle.unknown'),
    known: false,
  };
}

// Откуда взялась подзадача: кто её поставил
export function originLabel(origin: TaskOrigin): string {
  return t(`loop:origin.${origin}`);
}

// Вид итерации одним словом для «Хода»: подзадача (и кто её поставил), требования, приёмка, техревью задачи и т. д.
export function iterationRole(record: { kind: IterationKind; work: IterationWork | null }): string {
  switch (record.kind) {
    case 'task':
      return record.work?.subtask
        ? t('loop:role.subtask', { origin: originLabel(record.work.subtask.origin) })
        : t('loop:role.task');
    case 'spec':
      return t('loop:role.spec');
    case 'acceptance':
      return t('loop:role.acceptance');
    case 'review':
      return record.work ? t('loop:role.taskReview') : t('loop:role.codeReview');
    case 'plan':
      return t('loop:role.plan');
    case 'docs':
      return t('loop:role.docs');
    case 'merge':
      return t('loop:role.merge');
  }
}

// Значок вида итерации в Telegram; в окне тот же вид рисуется иконкой (KindMark)
export const KIND_EMOJI: Record<IterationKind, string> = {
  task: '🛠',
  spec: '📝',
  acceptance: '🎯',
  review: '🔍',
  plan: '🧭',
  docs: '📚',
  merge: '🔀',
};

// Вид итерации одним словом, когда известен только вид (статус цикла), без задачи и подзадачи
export function kindLabel(kind: IterationKind): string {
  return t(`loop:kind.${kind}`);
}
