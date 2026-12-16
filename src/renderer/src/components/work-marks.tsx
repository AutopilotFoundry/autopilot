import { Link } from '@tanstack/react-router';
import { Check, CircleAlert, GitMerge, Hourglass, Layers, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import type { IterationWork } from '@shared/loop';
import { SOLO_TAG } from '@shared/tasks';
import type { MergeState, TaskStatus } from '@shared/tasks';

import { t } from '../lib/i18n';

type Predecessor = IterationWork['after'][number];
type Tone = 'muted' | 'ok' | 'warn' | 'fail';

const TONE_CHIP: Record<Tone, string> = {
  muted: 'bg-sunken text-text-2',
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  fail: 'bg-fail-soft text-fail',
};

function Chip({
  icon: Icon,
  tone = 'muted',
  title,
  children,
}: {
  icon?: LucideIcon;
  tone?: Tone;
  title?: string;
  children: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 text-[11.5px] leading-[18px] ${TONE_CHIP[tone]}`}>
      {Icon ? <Icon className="size-3" aria-hidden /> : null}
      {children}
    </span>
  );
}

// Состояние предшественницы на старте итерации: сделана и слита — порядок соблюдён
function predecessorState(entry: { status: TaskStatus; merge: MergeState | null }): {
  tone: Tone;
  icon: LucideIcon;
  label: string;
} {
  if (entry.status === 'blocked')
    return { tone: 'fail', icon: CircleAlert, label: t('progress:marks.state.blocked') };
  if (entry.status === 'open')
    return { tone: 'warn', icon: Hourglass, label: t('progress:marks.state.open') };
  if (entry.merge === 'pending')
    return { tone: 'warn', icon: Hourglass, label: t('progress:marks.state.pending') };
  if (entry.merge === 'failed')
    return { tone: 'fail', icon: CircleAlert, label: t('progress:marks.state.failed') };
  return {
    tone: 'ok',
    icon: Check,
    label:
      entry.merge === 'merged' ? t('progress:marks.state.merged') : t('progress:marks.state.done'),
  };
}

// Пометки итерации в строке списка: слот, «идёт одна», порядок одной меткой (названия — в подсказке)
export function WorkMarksCompact({ work }: { work: IterationWork }) {
  const solo = work.tags.includes(SOLO_TAG);
  if (work.slot === null && !solo && work.after.length === 0) return null;
  return (
    <>
      {work.slot !== null ? (
        <Chip icon={Layers}>{t('progress:marks.slot', { slot: work.slot })}</Chip>
      ) : null}
      {solo ? (
        <Chip icon={Users} tone="warn">
          {t('progress:marks.solo')}
        </Chip>
      ) : null}
      {work.after.length > 0 ? (
        <Chip icon={GitMerge} title={work.after.map(entry => entry.title).join('\n')}>
          {t('progress:marks.afterCount', { count: work.after.length })}
        </Chip>
      ) : null}
    </>
  );
}

// Пометки итерации в карточке задачи: слот, метки, после каких задач она шла и в каком они были состоянии
export function WorkMarks({
  projectId,
  work,
  merge,
}: {
  projectId: string;
  work: IterationWork;
  // Слияние ветки задачи сейчас; null — без параллельной работы
  merge: MergeState | null;
}) {
  const hasChips = work.slot !== null || work.tags.length > 0 || merge !== null;
  if (!hasChips && work.after.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-2">
      {hasChips ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {work.slot !== null ? (
            <Chip icon={Layers} title={t('progress:marks.slotAbout')}>
              {t('progress:marks.slot', { slot: work.slot })}
            </Chip>
          ) : null}
          {work.tags.map(tag =>
            tag === SOLO_TAG ? (
              <Chip key={tag} icon={Users} tone="warn" title={t('progress:marks.soloAbout')}>
                {t('progress:marks.solo')}
              </Chip>
            ) : (
              <Chip key={tag}>{`[${tag}]`}</Chip>
            ),
          )}
          {merge !== null ? <MergeChip merge={merge} /> : null}
        </div>
      ) : null}
      {work.after.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] text-text-3">{t('progress:marks.afterHeading')}</span>
          <ul className="flex flex-col gap-0.5">
            {work.after.map(entry => (
              <PredecessorRow key={entry.id} projectId={projectId} entry={entry} />
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function MergeChip({ merge }: { merge: MergeState }) {
  if (merge === 'merged')
    return (
      <Chip icon={GitMerge} tone="ok">
        {t('progress:marks.merge.merged')}
      </Chip>
    );
  if (merge === 'failed')
    return (
      <Chip icon={CircleAlert} tone="fail">
        {t('progress:marks.merge.failed')}
      </Chip>
    );
  return (
    <Chip icon={Hourglass} tone="warn">
      {t('progress:marks.merge.pending')}
    </Chip>
  );
}

function PredecessorRow({ projectId, entry }: { projectId: string; entry: Predecessor }) {
  const state = predecessorState(entry);
  const Icon = state.icon;
  return (
    <li className="flex items-baseline gap-2 px-1.5 text-[12.5px]">
      <Icon
        className={`size-3.5 shrink-0 translate-y-0.5 ${state.tone === 'ok' ? 'text-ok' : state.tone === 'fail' ? 'text-fail' : 'text-warn'}`}
        aria-hidden
      />
      <Link
        to="/projects/$projectId/backlog"
        params={{ projectId }}
        search={{ item: entry.id }}
        className="min-w-0 flex-1 truncate text-text-2 hover:text-ink hover:underline">
        {entry.title}
      </Link>
      <span className="shrink-0 text-[11.5px] text-text-3">{state.label}</span>
    </li>
  );
}
