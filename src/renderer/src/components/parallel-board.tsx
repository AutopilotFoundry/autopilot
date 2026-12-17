import { Link } from '@tanstack/react-router';
import {
  Check,
  CircleAlert,
  Gavel,
  GitBranch,
  GitMerge,
  Hourglass,
  LoaderCircle,
  MessageSquareReply,
  Pause,
  Play,
  Power,
  RotateCcw,
  Server,
  ServerOff,
  SkipForward,
  Trash2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';

import type {
  LoopStatus,
  MergeEntryView,
  MergeStep,
  SlotEnvironmentView,
  SlotStatus,
} from '@shared/loop';

import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useEnvironments, useMerges } from '../lib/queries';
import { phaseMeta, TONE_SOFT, TONE_TEXT, TONE_VAR } from '../lib/vocabulary';
import type { Tone } from '../lib/vocabulary';

import { useConfirm } from './confirm';
import { HowItWorks } from './how-it-works';
import { KindMark, PhaseDot } from './marks';
import { AbortDialog, CheckDialog, isCheck, SteerDialog } from './slot-actions';
import { Button, IconButton, SectionTitle } from './ui';

// Шаги очереди, которые идут сами: показываются вращающейся отметкой
const ACTIVE_STEPS: MergeStep[] = ['rebasing', 'resolving', 'verifying', 'merging'];

const STEP_ICONS: Record<MergeStep, LucideIcon> = {
  queued: Hourglass,
  rebasing: GitBranch,
  resolving: GitBranch,
  verifying: LoaderCircle,
  awaiting: GitMerge,
  merging: GitMerge,
  failed: CircleAlert,
};

// Параллельная работа в «Ходе»: слоты — что делает каждый агент, и очередь слияния — какие ветки ждут попадания
// в основную. Без запуска слоты из настроек видны пустыми карточками. При одном слоте и пустой очереди панели нет.
// С командой окружения в настройках каждая карточка поднимает и гасит окружение своей копии
export function ParallelBoard({
  projectId,
  status,
  slotCount,
  hasEnvironment,
}: {
  projectId: string;
  status: LoopStatus;
  slotCount: number;
  hasEnvironment: boolean;
}) {
  const merges = useMerges(projectId);
  const entries = merges.data ?? [];
  const environments = useEnvironments(projectId, hasEnvironment && slotCount > 1);
  const environmentOf = (slot: number): SlotEnvironmentView | null =>
    hasEnvironment ? (environments.data?.find(view => view.slot === slot) ?? null) : null;
  const resting = status.slots.length === 0 && slotCount > 1;
  if (status.slots.length === 0 && !resting && entries.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {resting ? (
        <section aria-labelledby="slots-title" className="flex flex-col gap-2">
          <SectionTitle>
            <span id="slots-title">{t('progress:slot.heading')}</span>
          </SectionTitle>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {Array.from({ length: slotCount }, (_, index) => (
              <RestingSlotCard
                key={index}
                projectId={projectId}
                slot={index + 1}
                environment={environmentOf(index + 1)}
              />
            ))}
          </div>
        </section>
      ) : null}
      {status.slots.length > 0 ? (
        <section aria-labelledby="slots-title" className="flex flex-col gap-2">
          <SectionTitle>
            <span id="slots-title">{t('progress:slot.heading')}</span>
          </SectionTitle>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
            {status.slots.map(slot => (
              <SlotCard
                key={slot.slot}
                projectId={projectId}
                status={status}
                slot={slot}
                environment={environmentOf(slot.slot)}
              />
            ))}
          </div>
        </section>
      ) : null}
      {entries.length > 0 ? <MergeQueue projectId={projectId} entries={entries} /> : null}
    </div>
  );
}

// Оболочка карточки слота: цветная кромка и номер по тону фазы, статус плашкой
function SlotShell({
  slot,
  tone,
  label,
  live,
  children,
}: {
  slot: number;
  tone: Tone;
  label: string;
  live: boolean;
  children: ReactNode;
}) {
  return (
    <article
      className="flex min-h-[132px] min-w-0 flex-col gap-2.5 rounded-xl border-[1.5px] bg-raised p-3.5 shadow-card transition-[border-color,box-shadow] duration-300"
      style={
        live
          ? {
              borderColor: TONE_VAR[tone],
              boxShadow: `0 0 0 3px color-mix(in srgb, ${TONE_VAR[tone]} 14%, transparent)`,
            }
          : { borderColor: 'var(--line-strong)' }
      }>
      <header className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2">
          <span
            className={`inline-flex size-6 items-center justify-center rounded-md font-mono text-[12px] font-semibold ${live ? TONE_SOFT[tone] : 'bg-idle-soft text-text-2'}`}>
            {slot}
          </span>
          <span className="text-[12px] font-medium tracking-wide text-text-3 uppercase">
            {t('progress:slot.heading')}
          </span>
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium ${live ? TONE_SOFT[tone] : 'bg-idle-soft text-text-2'}`}>
          {label}
        </span>
      </header>
      {children}
    </article>
  );
}

function SlotCard({
  projectId,
  status,
  slot,
  environment,
}: {
  projectId: string;
  status: LoopStatus;
  slot: SlotStatus;
  environment: SlotEnvironmentView | null;
}) {
  const [dialog, setDialog] = useState<'steer' | 'abort' | 'check' | null>(null);
  const pause = useAction('loop.slotPause');
  const idle = slot.iteration === null;
  const meta = phaseMeta(slot.phase);
  const steerable = slot.phase === 'working' || slot.phase === 'fixing';
  const checking = isCheck(slot.kind, slot.phase);
  return (
    <SlotShell
      slot={slot.slot}
      tone={meta.tone}
      live={!idle}
      label={idle ? t(slot.paused ? 'progress:slot.paused' : 'progress:slot.idle') : meta.label}>
      {idle ? (
        <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-text-2">
          {slot.paused ? (
            <Pause aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <Hourglass aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          )}
          {t(slot.paused ? 'progress:slot.pausedAbout' : 'progress:slot.idleAbout')}
        </p>
      ) : (
        <div className="flex min-w-0 items-start gap-2">
          <PhaseDot phase={slot.phase} className="mt-1.5" />
          <div className="flex min-w-0 flex-col gap-1">
            {slot.itemId ? (
              <Link
                to="/projects/$projectId/backlog"
                params={{ projectId }}
                search={{ item: slot.itemId }}
                className="line-clamp-2 min-w-0 text-[13.5px] leading-snug font-semibold text-text hover:underline">
                {slot.task ?? '—'}
              </Link>
            ) : (
              <span className="line-clamp-2 min-w-0 text-[13.5px] leading-snug font-semibold text-text">
                {slot.task ?? '—'}
              </span>
            )}
            {slot.activeTool ? (
              <p
                className="truncate font-mono text-[11.5px] text-text-2"
                title={slot.activeTool.text}>
                <span className={TONE_TEXT[meta.tone]}>{slot.activeTool.tool}</span>{' '}
                {slot.activeTool.text}
              </p>
            ) : null}
          </div>
          {slot.kind ? <KindMark kind={slot.kind} outcome="running" /> : null}
        </div>
      )}
      {!idle && slot.paused ? (
        <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-warn">
          <Pause aria-hidden className="size-3.5" />
          {t('progress:slot.stopping')}
        </p>
      ) : null}
      {environment ? <EnvironmentState environment={environment} /> : null}
      <footer className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {slot.branch ? (
            <span
              className="inline-flex min-w-0 items-center gap-1 font-mono text-[11.5px] text-text-2"
              title={slot.branch}>
              <GitBranch aria-hidden className="size-3.5 shrink-0 text-text-3" />
              <span className="truncate">{slot.branch}</span>
            </span>
          ) : null}
          {slot.ports.map(port => (
            <PortChip key={port.name} name={port.name} port={port.port} />
          ))}
        </div>
        <div className="flex shrink-0 items-center">
          {environment ? (
            <EnvironmentButton projectId={projectId} environment={environment} />
          ) : null}
          {!status.stopRequested ? (
            <IconButton
              icon={slot.paused ? Play : Pause}
              label={t(slot.paused ? 'progress:slot.resume' : 'progress:slot.pause')}
              disabled={pause.isPending}
              onClick={() => pause.mutate({ projectId, slot: slot.slot, paused: !slot.paused })}
            />
          ) : null}
          {!idle ? (
            <>
              {steerable && !status.stopRequested ? (
                <IconButton
                  icon={MessageSquareReply}
                  label={t('layout:steer')}
                  onClick={() => setDialog('steer')}
                />
              ) : null}
              {checking && !status.stopRequested ? (
                <IconButton
                  icon={Gavel}
                  label={t('layout:check')}
                  onClick={() => setDialog('check')}
                />
              ) : null}
              <IconButton
                icon={SkipForward}
                label={t('layout:abort')}
                onClick={() => setDialog('abort')}
              />
            </>
          ) : null}
        </div>
      </footer>
      <SteerDialog
        projectId={projectId}
        status={status}
        slot={slot.slot}
        open={dialog === 'steer'}
        onOpenChange={open => setDialog(open ? 'steer' : null)}
      />
      <CheckDialog
        projectId={projectId}
        status={status}
        slot={slot.slot}
        open={dialog === 'check'}
        onOpenChange={open => setDialog(open ? 'check' : null)}
      />
      <AbortDialog
        projectId={projectId}
        status={status}
        slot={slot.slot}
        open={dialog === 'abort'}
        onOpenChange={open => setDialog(open ? 'abort' : null)}
      />
    </SlotShell>
  );
}

// Слот без запуска: цикл стоит, слот начнёт работу при запуске. Окружение его копии можно поднять и без цикла
function RestingSlotCard({
  projectId,
  slot,
  environment,
}: {
  projectId: string;
  slot: number;
  environment: SlotEnvironmentView | null;
}) {
  return (
    <SlotShell slot={slot} tone="idle" live={false} label={t('progress:slot.resting')}>
      <p className="flex items-start gap-2 text-[12.5px] leading-relaxed text-text-2">
        <Power aria-hidden className="mt-0.5 size-3.5 shrink-0" />
        {t('progress:slot.restingAbout')}
      </p>
      {environment ? (
        <>
          <EnvironmentState environment={environment} />
          <footer className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {environment.ports.map(port => (
                <PortChip key={port.name} name={port.name} port={port.port} />
              ))}
            </div>
            <EnvironmentButton projectId={projectId} environment={environment} />
          </footer>
        </>
      ) : null}
    </SlotShell>
  );
}

// Состояние окружения слота строкой: идёт подъём или остановка, работает, последний сбой с хвостом вывода
function EnvironmentState({ environment }: { environment: SlotEnvironmentView }) {
  const busy = environment.state === 'starting' || environment.state === 'stopping';
  return (
    <>
      {busy ? (
        <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-2">
          <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          {t(
            environment.state === 'starting'
              ? 'progress:slot.envStarting'
              : 'progress:slot.envStopping',
          )}
        </p>
      ) : null}
      {environment.state === 'running' ? (
        <p className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ok">
          <Server aria-hidden className="size-3.5" />
          {t(environment.held ? 'progress:slot.envHeld' : 'progress:slot.envRunning')}
        </p>
      ) : null}
      {environment.error && environment.state === 'stopped' ? (
        <p
          className="line-clamp-3 font-mono text-[11.5px] leading-snug whitespace-pre-wrap text-fail"
          title={environment.error}>
          {t('progress:slot.envFailed', { error: environment.error })}
        </p>
      ) : null}
    </>
  );
}

// Кнопка окружения слота: погашенное поднимает, работающее гасит; пока идёт подъём или остановка — недоступна
function EnvironmentButton({
  projectId,
  environment,
}: {
  projectId: string;
  environment: SlotEnvironmentView;
}) {
  const action = useAction('loop.environmentAction');
  const running = environment.state === 'running';
  const busy = environment.state === 'starting' || environment.state === 'stopping';
  const label = action.error
    ? errorText(action.error)
    : running
      ? t('progress:slot.envStop')
      : environment.copied
        ? t('progress:slot.envStart')
        : t('progress:slot.envNoCopy');
  return (
    <IconButton
      icon={running ? ServerOff : Server}
      label={label}
      disabled={busy || action.isPending || (!running && !environment.copied)}
      onClick={() =>
        action.mutate({
          projectId,
          slot: environment.slot,
          action: running ? 'stop' : 'start',
        })
      }
    />
  );
}

// Порт слота: нажатие копирует адрес, чтобы открыть его в браузере самому
function PortChip({ name, port }: { name: string; port: number }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      title={t('progress:slot.copyPort', { url: `http://localhost:${port}` })}
      onClick={() => {
        void navigator.clipboard.writeText(`http://localhost:${port}`).then(() => {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1200);
        });
      }}
      className="rounded border border-line px-1.5 font-mono text-[11px] text-text-2 hover:border-line-strong hover:text-text">
      {copied ? <Check className="inline size-3" aria-hidden /> : `${name}:${port}`}
    </button>
  );
}

function MergeQueue({ projectId, entries }: { projectId: string; entries: MergeEntryView[] }) {
  const target = entries.find(entry => entry.target)?.target ?? '';
  return (
    <section aria-labelledby="merges-title" className="flex flex-col gap-2">
      <SectionTitle
        aside={
          target ? <span className="font-mono text-[12px] text-text-3">→ {target}</span> : undefined
        }>
        <span id="merges-title">{t('progress:merge.heading', { count: entries.length })}</span>
      </SectionTitle>
      <HowItWorks
        storageKey="merge-queue"
        title={t('progress:merge.howTitle')}
        steps={[
          t('progress:merge.how1'),
          t('progress:merge.how2'),
          t('progress:merge.how3'),
          t('progress:merge.how4'),
          t('progress:merge.how5'),
          t('progress:merge.how6'),
        ]}
        note={t('progress:merge.howNote')}
      />
      <ol className="flex flex-col divide-y divide-line rounded-lg border border-line bg-raised shadow-card">
        {entries.map((entry, index) => (
          <MergeRow key={entry.id} projectId={projectId} entry={entry} position={index + 1} />
        ))}
      </ol>
    </section>
  );
}

function MergeRow({
  projectId,
  entry,
  position,
}: {
  projectId: string;
  entry: MergeEntryView;
  position: number;
}) {
  const action = useAction('loop.mergeAction');
  const { ask, dialog } = useConfirm();
  const Icon = STEP_ICONS[entry.step];
  const active = ACTIVE_STEPS.includes(entry.step);
  const failed = entry.step === 'failed';
  const run = (kind: 'merge' | 'retry' | 'drop'): void =>
    action.mutate({ projectId, itemId: entry.itemId ?? entry.id, action: kind });
  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex items-center gap-3">
        <span className="w-4 shrink-0 text-right font-mono text-[12px] text-text-3 tabular">
          {position}
        </span>
        <Icon
          aria-hidden
          className={`size-4 shrink-0 ${failed ? 'text-fail' : entry.step === 'awaiting' ? 'text-warn' : 'text-text-2'} ${active && entry.step === 'verifying' ? 'animate-spin' : ''}`}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {entry.itemId ? (
            <Link
              to="/projects/$projectId/backlog"
              params={{ projectId }}
              search={{ item: entry.itemId }}
              className="truncate text-[13px] font-medium hover:underline">
              {entry.title}
            </Link>
          ) : (
            <span className="truncate text-[13px] font-medium">{entry.title}</span>
          )}
          <span className="truncate font-mono text-[11.5px] text-text-3">
            {entry.branch}
            {entry.commits > 0 ? ` · ${t('progress:merge.commits', { count: entry.commits })}` : ''}
          </span>
        </div>
        <span
          className={`shrink-0 text-[12px] ${failed ? 'text-fail' : entry.step === 'awaiting' ? 'text-warn' : 'text-text-2'}`}>
          {t(`progress:merge.step.${entry.step}`)}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {entry.step === 'awaiting' ? (
            <Button
              size="sm"
              variant="primary"
              icon={GitMerge}
              busy={action.isPending && action.variables.action === 'merge'}
              onClick={() => run('merge')}>
              {t('progress:merge.merge')}
            </Button>
          ) : null}
          {failed ? (
            <Button
              size="sm"
              icon={RotateCcw}
              busy={action.isPending && action.variables.action === 'retry'}
              onClick={() => run('retry')}>
              {t('progress:merge.retry')}
            </Button>
          ) : null}
          {!active ? (
            <IconButton
              icon={Trash2}
              label={t('progress:merge.drop')}
              onClick={() =>
                ask({
                  title: t('progress:merge.dropTitle'),
                  body: t('progress:merge.dropAbout', { branch: entry.branch }),
                  confirmLabel: t('progress:merge.drop'),
                  onConfirm: () => run('drop'),
                })
              }
            />
          ) : null}
        </div>
      </div>
      {entry.reason && failed ? (
        <p className="ml-7 line-clamp-3 text-[12px] leading-relaxed whitespace-pre-wrap text-fail">
          {entry.reason}
        </p>
      ) : null}
      {action.error ? (
        <p className="ml-7 text-[12px] text-fail">{errorText(action.error)}</p>
      ) : null}
      {dialog}
    </li>
  );
}
