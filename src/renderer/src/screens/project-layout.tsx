import { Link, Outlet, useNavigate, useParams } from '@tanstack/react-router';
import {
  ArrowRight,
  CircleStop,
  FastForward,
  FolderOpen,
  Gavel,
  Lightbulb,
  MessageSquareReply,
  Play,
  ShieldCheck,
  SkipForward,
  Terminal,
  Undo2,
} from 'lucide-react';
import { useState } from 'react';

import type { ProjectDetails } from '@shared/api';
import { kindLabel } from '@shared/iteration-labels';
import type { LoopStatus } from '@shared/loop';
import { reviewerQueue, taskAuthor } from '@shared/project-config';
import type { ReviewScopeKind } from '@shared/project-config';

import { agentTitle } from '../components/config-editors';
import { ConfirmDialog } from '../components/confirm';
import { FirstRunChecklist } from '../components/first-run';
import { JournalDock } from '../components/journal-dock';
import { OutcomeMark, PhaseDot } from '../components/marks';
import { ShareOfferToast } from '../components/share-offer-toast';
import { SearchButton } from '../components/shell';
import { AbortDialog, CheckDialog, isCheck, SteerDialog } from '../components/slot-actions';
import { TaskLink } from '../components/task-link';
import { Banner, Button, IconButton } from '../components/ui';
import { ApiError, call, errorText } from '../lib/api';
import { duration, shortPath, time } from '../lib/format';
import { t } from '../lib/i18n';
import { keys, useAction, useProject, useWorkingTree } from '../lib/queries';
import { useNow } from '../lib/use-now';
import { isBusy, outcomeMeta, phaseMeta, TONE_TEXT } from '../lib/vocabulary';

import { OpenedTaskWindow } from './backlog';

const TABS = [
  { to: '/projects/$projectId', key: 'overview', exact: true },
  { to: '/projects/$projectId/report', key: 'report', exact: false },
  { to: '/projects/$projectId/analytics', key: 'analytics', exact: false },
  { to: '/projects/$projectId/backlog', key: 'backlog', exact: false },
  { to: '/projects/$projectId/video', key: 'video', exact: false },
  { to: '/projects/$projectId/chat', key: 'chat', exact: false },
  { to: '/projects/$projectId/files', key: 'files', exact: false },
  { to: '/projects/$projectId/settings', key: 'settings', exact: false },
] as const;

export function ProjectLayout() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const project = useProject(projectId);

  if (project.isPending) return <div className="flex-1" aria-busy />;
  if (project.isError) {
    return (
      <div className="p-8">
        <Banner tone="fail" title={t('layout:notOpened')}>
          {errorText(project.error)}
        </Banner>
      </div>
    );
  }
  const details = project.data;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="drag shrink-0 border-b border-line bg-surface px-8 pt-3.5">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(200px,440px)_minmax(max-content,1fr)] items-start gap-6">
          <div className="min-w-0">
            <h1 className="truncate text-[19px] font-semibold tracking-[-0.015em]">
              {details.name}
            </h1>
            <button
              type="button"
              onClick={() => void call('app.openPath', { path: details.rootDir })}
              className="no-drag mt-0.5 inline-flex max-w-full items-center gap-1.5 truncate font-mono text-[12px] text-text-3 transition-colors hover:text-text-2">
              <FolderOpen className="size-3.5 shrink-0" aria-hidden />
              {shortPath(details.rootDir)}
            </button>
          </div>
          <SearchButton />
          <div className="flex min-w-0 justify-end">
            <LoopControls
              projectId={projectId}
              status={details.status}
              disabled={details.config === null}
            />
          </div>
        </div>
        <Instrument details={details} />
        <nav className="no-drag -mb-px flex gap-1" aria-label={t('layout:sections')}>
          {TABS.filter(tab => tab.key !== 'video' || details.config?.kind === 'content').map(
            tab => (
              <Link
                key={tab.to}
                to={tab.to}
                params={{ projectId }}
                activeOptions={{ exact: tab.exact, includeSearch: false }}
                className="border-b-2 border-transparent px-3 pt-1 pb-2.5 text-[13.5px] font-medium text-text-3 transition-colors hover:text-text data-[status=active]:border-ink data-[status=active]:text-text">
                {t(`layout:tabs.${tab.key}`)}
              </Link>
            ),
          )}
        </nav>
      </header>
      {details.configError ? (
        <div className="px-8 pt-5">
          <Banner tone="fail" title={t('layout:configBroken')}>
            {t('layout:configFix', { error: details.configError })}
          </Banner>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </div>
      <JournalDock projectId={projectId} />
      <ShareOfferToast projectId={projectId} />
      <OpenedTaskWindow projectId={projectId} />
    </div>
  );
}

// Строка прибора: линованная полоса показаний — состояние, номер, время и задача одной строкой
function Instrument({ details }: { details: ProjectDetails }) {
  const now = useNow(1000);
  const { status, lastIteration: last } = details;
  const maxFails = details.config?.loop.maxConsecutiveFails ?? null;
  const meta = phaseMeta(status.phase);
  const resumeIn = status.resumeAt ? new Date(status.resumeAt).getTime() - now : null;
  const stopped = status.phase === 'stopped';
  const next = stopped ? details.nextTask : null;
  const task = stopped
    ? (next?.title ?? null)
    : (status.task ?? (isBusy(status.phase) ? t('layout:planning') : null));
  return (
    <div className="no-drag mt-4 mb-3 flex min-h-[42px] items-center gap-5 border-y border-line py-2 text-[13px]">
      <div className="flex w-[168px] shrink-0 items-center gap-2.5">
        <PhaseDot phase={status.phase} />
        <span className={`font-semibold ${TONE_TEXT[meta.tone]}`}>{meta.label}</span>
      </div>
      {stopped && last ? (
        <span className="flex shrink-0 items-center gap-2 border-l border-line pl-5 text-text-2">
          <OutcomeMark outcome={last.outcome} size={10} />
          <span className="font-mono tabular">{t('ui:number', { number: last.number })}</span>
          <span>{outcomeMeta(last.outcome).label}</span>
          <span className="font-mono text-text-3 tabular">
            {time(last.finishedAt ?? last.startedAt)}
          </span>
        </span>
      ) : null}
      {!stopped && status.iteration ? (
        <span className="shrink-0 border-l border-line pl-5 font-mono text-text-2 tabular">
          {t('ui:number', { number: status.iteration })}
        </span>
      ) : null}
      <p className="min-w-0 flex-1 truncate border-l border-line pl-5" title={task ?? undefined}>
        {task ? (
          <>
            {stopped ? (
              <span className="mr-2 text-[11px] font-medium tracking-wide text-text-3 uppercase">
                {t('layout:next')}
              </span>
            ) : null}
            {!stopped && status.kind ? (
              <span className="text-text-3">{kindLabel(status.kind)} · </span>
            ) : null}
            {next ? (
              <TaskLink
                itemId={next.id}
                className="group inline-flex max-w-full items-center gap-1.5 align-middle text-[14px] font-semibold text-text hover:text-ink">
                <span className="truncate">{next.title}</span>
                <ArrowRight
                  className="size-3.5 shrink-0 text-text-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                  aria-hidden
                />
              </TaskLink>
            ) : (
              task
            )}
          </>
        ) : (
          <span className="text-text-3">
            {stopped ? (status.message ?? t('layout:emptyBacklog')) : ''}
            {stopped && !status.message ? (
              <Link
                to="/projects/$projectId/backlog"
                params={{ projectId: details.id }}
                className="ml-2 font-medium text-text-2 hover:text-ink">
                {t('layout:openBacklog')}
              </Link>
            ) : null}
          </span>
        )}
      </p>
      {stopped && status.message && task ? (
        <span className="max-w-[240px] shrink-0 truncate text-text-3" title={status.message}>
          {status.message}
        </span>
      ) : null}
      {/* Слот команды держит ширину всё время работы цикла: строка не прыгает, когда агент начинает и заканчивает команды */}
      {!stopped ? (
        <span
          className="flex w-[30%] max-w-[380px] min-w-[160px] shrink-0 items-center gap-1.5 border-l border-line pl-5 font-mono text-[12px] text-text-2"
          title={
            status.activeTool ? `${status.activeTool.tool}: ${status.activeTool.text}` : undefined
          }>
          {status.activeTool ? (
            <>
              <Terminal className="size-3.5 shrink-0 text-text-3" aria-hidden />
              <span className="min-w-0 truncate">
                {status.activeTool.text || status.activeTool.tool}
              </span>
              <span className="shrink-0 text-text-3 tabular">
                · {duration(Math.max(0, now - new Date(status.activeTool.since).getTime()))}
              </span>
            </>
          ) : null}
        </span>
      ) : null}
      {!stopped ? (
        <dl className="flex shrink-0 items-center gap-4 text-[12px] text-text-3">
          {status.stopRequested ? (
            <dd className="font-medium text-warn">{t('layout:stopping')}</dd>
          ) : null}
          {resumeIn !== null && resumeIn > 0 ? (
            <div className="flex gap-1">
              <dt>{t('layout:resumeIn')}</dt>
              <dd className="font-mono text-text-2 tabular">{duration(resumeIn)}</dd>
            </div>
          ) : null}
          {status.consecutiveFails > 0 && maxFails !== null ? (
            <div className="flex gap-1">
              <dt>{t('layout:fails')}</dt>
              <dd className="font-mono text-warn tabular">
                {status.consecutiveFails}/{maxFails}
              </dd>
            </div>
          ) : null}
          {status.branch ? (
            <dd className="max-w-[180px] truncate font-mono">{status.branch}</dd>
          ) : null}
          {status.startedAt ? (
            <dd className="min-w-[56px] text-right font-mono text-text-2 tabular">
              {duration(now - new Date(status.startedAt).getTime())}
            </dd>
          ) : null}
        </dl>
      ) : null}
    </div>
  );
}

// Что сделает решающая кнопка: по настройкам проекта, чтобы человек видел последствия до нажатия
const REVIEW_SCOPE_OPTIONS: ReviewScopeKind[] = ['new', 'project'];

function ActionDescription({
  kind,
  project,
  status,
  reviewScope,
  onReviewScope,
}: {
  kind: 'start' | 'plan' | 'review' | 'stop';
  project: ProjectDetails | null;
  status: LoopStatus;
  reviewScope: ReviewScopeKind;
  onReviewScope: (scope: ReviewScopeKind) => void;
}) {
  const config = project?.config ?? null;
  if (kind === 'stop') {
    return (
      <div className="flex flex-col gap-2">
        <p>
          {status.iteration !== null
            ? status.task
              ? t('layout:stopIterationTask', { number: status.iteration, task: status.task })
              : t('layout:stopIteration', { number: status.iteration })
            : t('layout:stopNow')}
        </p>
        <p className="text-text-3">{t('layout:stopUndo')}</p>
      </div>
    );
  }
  if (kind === 'review') {
    const queue = config ? reviewerQueue(config) : [];
    const first = queue[0];
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2" role="radiogroup" aria-label={t('layout:reviewWhat')}>
          {REVIEW_SCOPE_OPTIONS.map(option => (
            <label
              key={option}
              className="flex cursor-pointer gap-2.5 rounded-lg border border-line p-3 has-checked:border-ink has-checked:bg-ink-soft">
              <input
                type="radio"
                name="review-scope"
                className="mt-1"
                checked={reviewScope === option}
                onChange={() => onReviewScope(option)}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium text-text">
                  {t(`layout:reviewScope.${option}.title`)}
                </span>
                <span className="text-[12.5px] text-text-3">
                  {t(`layout:reviewScope.${option}.about`)}
                </span>
              </span>
            </label>
          ))}
        </div>
        <p>
          {status.phase === 'stopped' ? t('layout:reviewStopped') : t('layout:reviewRunning')}{' '}
          {t('layout:reviewNote')}
        </p>
        {first ? (
          <p className="text-text-3">
            {t('layout:reviewer', {
              agent: agentTitle(first.setup),
              model: first.model,
              effort: first.effort,
            })}
            {queue.length > 1
              ? t('layout:reviewerFallbacks', {
                  queue: queue
                    .slice(1)
                    .map(entry => `${agentTitle(entry.setup)} (${entry.model})`)
                    .join(t('layout:then')),
                })
              : ''}
            {t('layout:reviewerSettings')}
          </p>
        ) : null}
      </div>
    );
  }
  if (kind === 'plan') {
    const byPm = config !== null && taskAuthor(config.workflow) === 'pm';
    return (
      <div className="flex flex-col gap-2">
        <p>{t('layout:planAbout', { who: byPm ? t('layout:pm') : t('layout:agent') })}</p>
        <p className="text-text-3">
          {t('layout:planHint')}
          {config && !byPm ? t('layout:planModel', { model: config.models.plan.model }) : ''}
          {byPm ? t('layout:planPmModel') : ''}
        </p>
      </div>
    );
  }
  const limits: string[] = [];
  if (config) {
    if (config.loop.maxIterationsPerRun > 0)
      limits.push(t('layout:limitIterations', { count: config.loop.maxIterationsPerRun }));
    if (config.loop.maxCostPerRunUsd > 0)
      limits.push(t('layout:limitCost', { cost: config.loop.maxCostPerRunUsd }));
    limits.push(t('layout:limitFails', { count: config.loop.maxConsecutiveFails }));
  }
  return (
    <div className="flex flex-col gap-2">
      <p>{t('layout:startAbout')}</p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-text-2">
        {project ? <li>{t('layout:openTasks', { count: project.openTasks })}</li> : null}
        {config ? (
          <li>
            {config.loop.branchMode === 'task'
              ? t('layout:taskBranch', { pattern: config.loop.git.taskBranchPattern })
              : config.loop.branchMode === 'run'
                ? t('layout:runBranch', { prefix: config.loop.branchPrefix })
                : t('layout:currentBranch')}
          </li>
        ) : null}
        {limits.length > 0 ? <li>{t('layout:autoStop', { limits: limits.join(', ') })}</li> : null}
        {config ? (
          <li>{config.loop.stopOnLimit ? t('layout:limitStop') : t('layout:limitWait')}</li>
        ) : null}
      </ul>
    </div>
  );
}

function LoopControls({
  projectId,
  status,
  disabled,
}: {
  projectId: string;
  status: LoopStatus;
  disabled: boolean;
}) {
  const [hardStop, setHardStop] = useState(false);
  // Чем запускаться после ответа про незакоммиченные правки: циклом или разовым планированием
  const [dirtyPrompt, setDirtyPrompt] = useState<'start' | 'plan' | 'review' | null>(null);
  const [abortConfirm, setAbortConfirm] = useState(false);
  const [steerOpen, setSteerOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [stashConfirm, setStashConfirm] = useState(false);
  // Решающие действия сначала описываются в диалоге: что именно произойдёт и когда цикл остановится
  const [confirm, setConfirm] = useState<'start' | 'plan' | 'review' | 'stop' | null>(null);
  const [reviewScope, setReviewScope] = useState<ReviewScopeKind>('new');
  const project = useProject(projectId);
  const start = useAction('loop.start');
  const plan = useAction('loop.planOnce');
  const review = useAction('loop.reviewOnce');
  const stop = useAction('loop.stop');
  const cancel = useAction('loop.cancelStop');
  const skip = useAction('loop.skipPause');
  const stash = useAction('loop.discardDirty', () => [keys.tree(projectId)]);
  const tree = useWorkingTree(projectId, dirtyPrompt !== null);
  const navigate = useNavigate();
  // Первый запуск цикла: вместо обычного подтверждения — сводка настроек и путь в них. Проект без единой итерации
  // ещё ни разу не работал, после первой итерации вопрос не повторяется
  const firstRun = confirm === 'start' && project.data?.lastIteration === null;
  const startError = start.error ?? plan.error ?? review.error;

  const launch = (kind: 'start' | 'plan' | 'review', allowDirty: boolean): void => {
    const options = {
      onSuccess: () => setDirtyPrompt(null),
      onError: (error: Error) => {
        if (error instanceof ApiError && error.code === 'repo-dirty') setDirtyPrompt(kind);
      },
    };
    if (kind === 'plan') plan.mutate({ projectId, allowDirty }, options);
    else if (kind === 'review')
      review.mutate({ projectId, allowDirty, scope: reviewScope }, options);
    else start.mutate({ projectId, allowDirty }, options);
  };

  const active = status.phase !== 'stopped';
  const pausing =
    status.phase === 'idle-pause' ||
    status.phase === 'fail-pause' ||
    status.phase === 'waiting-limit';
  const iterating =
    status.phase === 'working' ||
    status.phase === 'verifying' ||
    status.phase === 'fixing' ||
    status.phase === 'waiting-limit';
  const dirtyRepos = tree.data?.filter(repo => repo.dirty.length > 0) ?? [];

  return (
    <div className="no-drag flex flex-col items-end gap-2">
      <div className="flex items-center gap-2">
        <Button
          icon={ShieldCheck}
          busy={review.isPending}
          disabled={disabled || status.phase === 'stopping'}
          onClick={() => setConfirm('review')}
          title={t('layout:reviewTitle')}>
          {t('layout:review')}
        </Button>
        {!active ? (
          <>
            <Button
              icon={Lightbulb}
              busy={plan.isPending}
              disabled={disabled}
              onClick={() => setConfirm('plan')}
              title={t('layout:planTitle')}>
              {t('layout:plan')}
            </Button>
            <Button
              variant="primary"
              icon={Play}
              busy={start.isPending}
              disabled={disabled}
              onClick={() => setConfirm('start')}
              title={t('layout:startTitle')}>
              {t('layout:start')}
            </Button>
          </>
        ) : (
          <>
            {pausing ? (
              <Button
                icon={FastForward}
                busy={skip.isPending}
                onClick={() => skip.mutate({ projectId })}>
                {status.phase === 'waiting-limit' ? t('layout:checkLimit') : t('layout:skipPause')}
              </Button>
            ) : null}
            {status.stopRequested ? (
              status.phase !== 'stopping' ? (
                <Button
                  icon={Undo2}
                  busy={cancel.isPending}
                  onClick={() => cancel.mutate({ projectId })}>
                  {t('layout:keep')}
                </Button>
              ) : null
            ) : (
              <Button
                icon={CircleStop}
                busy={stop.isPending}
                onClick={() => setConfirm('stop')}
                title={t('layout:stopAfterTitle')}>
                {t('layout:stopAfter')}
              </Button>
            )}
            {(status.phase === 'working' || status.phase === 'fixing') && !status.stopRequested ? (
              <Button
                icon={MessageSquareReply}
                onClick={() => setSteerOpen(true)}
                title={t('layout:steerTitle')}>
                {t('layout:steer')}
              </Button>
            ) : null}
            {!status.stopRequested &&
            (status.slots.length > 0
              ? status.slots.some(entry => isCheck(entry.kind, entry.phase))
              : isCheck(status.kind, status.phase)) ? (
              <Button
                icon={Gavel}
                onClick={() => setCheckOpen(true)}
                title={t('layout:checkTitle')}>
                {t('layout:check')}
              </Button>
            ) : null}
            {iterating && status.phase !== 'stopping' ? (
              <Button
                icon={SkipForward}
                onClick={() => setAbortConfirm(true)}
                title={t('layout:abortTitle')}>
                {t('layout:abort')}
              </Button>
            ) : null}
            <IconButton
              icon={CircleStop}
              label={t('layout:hardStop')}
              disabled={status.phase === 'stopping'}
              className="text-fail hover:text-fail"
              onClick={() => setHardStop(true)}
            />
          </>
        )}
      </div>
      {startError && !(startError instanceof ApiError && startError.code === 'repo-dirty') ? (
        <p role="alert" className="max-w-[460px] text-right text-[12.5px] text-fail">
          {errorText(startError)}
        </p>
      ) : null}
      {dirtyPrompt !== null && !active ? (
        <div className="w-[460px] rounded-lg border border-warn/40 bg-warn-soft p-3.5 text-[13px]">
          <p className="font-semibold text-warn">{t('layout:dirty')}</p>
          <ul className="mt-1.5 space-y-0.5 text-text-2">
            {dirtyRepos.map(repo => (
              <li key={repo.repo}>
                <span className="font-medium text-text">{repo.repo}</span>:{' '}
                {t('layout:dirtyFiles', { count: repo.dirty.length })}
              </li>
            ))}
          </ul>
          <p className="mt-2 leading-relaxed text-text-2">
            {dirtyPrompt === 'plan' || dirtyPrompt === 'review'
              ? t('layout:dirtyReview')
              : t('layout:dirtyStart')}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDirtyPrompt(null)}>
              {t('layout:cancel')}
            </Button>
            <Button size="sm" onClick={() => setStashConfirm(true)}>
              {t('layout:stash')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              busy={start.isPending || plan.isPending}
              disabled={dirtyPrompt === 'review'}
              onClick={() => launch(dirtyPrompt, true)}>
              {dirtyPrompt === 'plan' ? t('layout:planDirty') : t('layout:startDirty')}
            </Button>
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={open => {
          if (!open) setConfirm(null);
        }}
        tone="primary"
        title={firstRun ? t('ui:firstRun.title') : t(`layout:confirm.${confirm ?? 'start'}`)}
        confirmLabel={
          firstRun ? t('ui:firstRun.start') : t(`layout:confirmLabel.${confirm ?? 'start'}`)
        }
        busy={start.isPending || plan.isPending || review.isPending || stop.isPending}
        secondary={
          firstRun
            ? {
                label: t('ui:firstRun.settings'),
                onClick: () => {
                  setConfirm(null);
                  void navigate({
                    to: '/projects/$projectId/settings',
                    params: { projectId },
                    search: { tab: 'project', section: 'mode' },
                  });
                },
              }
            : undefined
        }
        onConfirm={() => {
          const kind = confirm;
          setConfirm(null);
          if (kind === 'stop') stop.mutate({ projectId, mode: 'soft' });
          else if (kind) launch(kind, false);
        }}>
        {firstRun && project.data ? (
          <FirstRunChecklist project={project.data} />
        ) : confirm ? (
          <ActionDescription
            kind={confirm}
            project={project.data ?? null}
            status={status}
            reviewScope={reviewScope}
            onReviewScope={setReviewScope}
          />
        ) : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={hardStop}
        onOpenChange={setHardStop}
        title={t('layout:hardTitle')}
        confirmLabel={t('layout:keepChanges')}
        busy={stop.isPending && stop.variables.mode === 'now'}
        onConfirm={() =>
          stop.mutate({ projectId, mode: 'now' }, { onSettled: () => setHardStop(false) })
        }
        secondary={
          iterating
            ? {
                label: t('layout:revertIteration'),
                busy: stop.isPending && stop.variables.mode === 'revert',
                onClick: () =>
                  stop.mutate(
                    { projectId, mode: 'revert' },
                    { onSettled: () => setHardStop(false) },
                  ),
              }
            : undefined
        }>
        {t('layout:hardAbout')}
        {iterating ? t('layout:hardRevert') : ''}
      </ConfirmDialog>
      <ConfirmDialog
        open={stashConfirm}
        onOpenChange={setStashConfirm}
        title={t('layout:stashTitle')}
        confirmLabel={t('layout:stash')}
        busy={stash.isPending}
        onConfirm={() =>
          stash.mutate(
            { projectId },
            {
              onSettled: () => setStashConfirm(false),
              onSuccess: () => launch(dirtyPrompt ?? 'start', false),
            },
          )
        }>
        {t('layout:stashAbout', { repos: dirtyRepos.map(repo => repo.repo).join(', ') })}
      </ConfirmDialog>
      <SteerDialog
        projectId={projectId}
        status={status}
        open={steerOpen}
        onOpenChange={setSteerOpen}
      />
      <CheckDialog
        projectId={projectId}
        status={status}
        open={checkOpen}
        onOpenChange={setCheckOpen}
      />
      <AbortDialog
        projectId={projectId}
        status={status}
        open={abortConfirm}
        onOpenChange={setAbortConfirm}
      />
    </div>
  );
}
