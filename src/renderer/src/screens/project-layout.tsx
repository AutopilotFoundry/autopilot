import { Link, Outlet, useParams } from '@tanstack/react-router';
import {
  CircleStop,
  FastForward,
  FolderOpen,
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
import type { LoopStatus, SteerMode } from '@shared/loop';
import { reviewerQueue, taskAuthor } from '@shared/project-config';
import type { ReviewScopeKind } from '@shared/project-config';

import { AttachBar, AttachDropZone, useAttachments } from '../components/attachments';
import { agentTitle } from '../components/config-editors';
import { ConfirmDialog } from '../components/confirm';
import { JournalDock } from '../components/journal-dock';
import { OutcomeMark, PhaseDot } from '../components/marks';
import { Banner, Button, IconButton, Textarea } from '../components/ui';
import { ApiError, call, errorText } from '../lib/api';
import { duration, shortPath, time } from '../lib/format';
import { keys, useAction, useProject, useWorkingTree } from '../lib/queries';
import { useNow } from '../lib/use-now';
import { isBusy, OUTCOME, PHASE, TONE_TEXT } from '../lib/vocabulary';

const TABS = [
  { to: '/projects/$projectId', label: 'Ход', exact: true },
  { to: '/projects/$projectId/report', label: 'Отчёт', exact: false },
  { to: '/projects/$projectId/analytics', label: 'Аналитика', exact: false },
  { to: '/projects/$projectId/backlog', label: 'Бэклог', exact: false },
  { to: '/projects/$projectId/chat', label: 'Обсуждение', exact: false },
  { to: '/projects/$projectId/files', label: 'Файлы и промпты', exact: false },
  { to: '/projects/$projectId/settings', label: 'Настройки', exact: false },
] as const;

export function ProjectLayout() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const project = useProject(projectId);

  if (project.isPending) return <div className="flex-1" aria-busy />;
  if (project.isError) {
    return (
      <div className="p-8">
        <Banner tone="fail" title="Проект не открылся">
          {errorText(project.error)}
        </Banner>
      </div>
    );
  }
  const details = project.data;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="drag shrink-0 border-b border-line bg-surface px-8 pt-3.5">
        <div className="flex items-start justify-between gap-6">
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
          <LoopControls
            projectId={projectId}
            status={details.status}
            disabled={details.config === null}
          />
        </div>
        <Instrument details={details} />
        <nav className="no-drag -mb-px flex gap-1" aria-label="Разделы проекта">
          {TABS.map(tab => (
            <Link
              key={tab.to}
              to={tab.to}
              params={{ projectId }}
              activeOptions={{ exact: tab.exact, includeSearch: false }}
              className="border-b-2 border-transparent px-3 pt-1 pb-2.5 text-[13.5px] font-medium text-text-3 transition-colors hover:text-text data-[status=active]:border-ink data-[status=active]:text-text">
              {tab.label}
            </Link>
          ))}
        </nav>
      </header>
      {details.configError ? (
        <div className="px-8 pt-5">
          <Banner tone="fail" title="Конфигурация проекта не читается">
            {details.configError}. Исправь .autopilot/config.json или пересохрани настройки.
          </Banner>
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Outlet />
      </div>
      <JournalDock projectId={projectId} />
    </div>
  );
}

// Строка прибора: линованная полоса показаний — состояние, номер, время и задача одной строкой
function Instrument({ details }: { details: ProjectDetails }) {
  const now = useNow(1000);
  const { status, lastIteration: last } = details;
  const maxFails = details.config?.loop.maxConsecutiveFails ?? null;
  const meta = PHASE[status.phase];
  const resumeIn = status.resumeAt ? new Date(status.resumeAt).getTime() - now : null;
  const stopped = status.phase === 'stopped';
  const task = stopped
    ? details.nextTask
    : (status.task ?? (isBusy(status.phase) ? 'Планирование задач' : null));
  return (
    <div className="no-drag mt-4 mb-3 flex min-h-[42px] items-center gap-5 border-y border-line py-2 text-[13px]">
      <div className="flex w-[168px] shrink-0 items-center gap-2.5">
        <PhaseDot phase={status.phase} />
        <span className={`font-semibold ${TONE_TEXT[meta.tone]}`}>{meta.label}</span>
      </div>
      {stopped && last ? (
        <span className="flex shrink-0 items-center gap-2 border-l border-line pl-5 text-text-2">
          <OutcomeMark outcome={last.outcome} size={10} />
          <span className="font-mono tabular">№{last.number}</span>
          <span>{OUTCOME[last.outcome].label}</span>
          <span className="font-mono text-text-3 tabular">
            {time(last.finishedAt ?? last.startedAt)}
          </span>
        </span>
      ) : null}
      {!stopped && status.iteration ? (
        <span className="shrink-0 border-l border-line pl-5 font-mono text-text-2 tabular">
          №{status.iteration}
        </span>
      ) : null}
      <p className="min-w-0 flex-1 truncate border-l border-line pl-5" title={task ?? undefined}>
        {task ? (
          <>
            {stopped ? <span className="text-text-3">следующая: </span> : null}
            {task}
          </>
        ) : (
          <span className="text-text-3">
            {stopped ? (status.message ?? 'бэклог пуст — цикл начнёт с планирования') : ''}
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
            <dd className="font-medium text-warn">остановится после итерации</dd>
          ) : null}
          {resumeIn !== null && resumeIn > 0 ? (
            <div className="flex gap-1">
              <dt>продолжит через</dt>
              <dd className="font-mono text-text-2 tabular">{duration(resumeIn)}</dd>
            </div>
          ) : null}
          {status.consecutiveFails > 0 && maxFails !== null ? (
            <div className="flex gap-1">
              <dt>неудач подряд</dt>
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
const REVIEW_SCOPE_OPTIONS: { scope: ReviewScopeKind; title: string; about: string }[] = [
  {
    scope: 'new',
    title: 'Новые коммиты',
    about:
      'Всё, чего ещё не видел ревьюер: после прошлого ревью, а в первый раз — от ответвления от main (в самой main — весь репозиторий)',
  },
  {
    scope: 'project',
    title: 'Весь проект',
    about: 'Аудит целиком: архитектура, ключевые модули и рискованные места. Дольше и дороже',
  },
];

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
            ? `Итерация №${status.iteration}${status.task ? ` «${status.task}»` : ''} доработает до конца и пройдёт проверки, затем цикл остановится.`
            : 'Цикл остановится, не начиная следующую итерацию.'}
        </p>
        <p className="text-text-3">Передумаешь — нажми «Не останавливать», пока итерация идёт.</p>
      </div>
    );
  }
  if (kind === 'review') {
    const queue = config ? reviewerQueue(config) : [];
    const first = queue[0];
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="Что ревьюить">
          {REVIEW_SCOPE_OPTIONS.map(option => (
            <label
              key={option.scope}
              className="flex cursor-pointer gap-2.5 rounded-lg border border-line p-3 has-checked:border-ink has-checked:bg-ink-soft">
              <input
                type="radio"
                name="review-scope"
                className="mt-1"
                checked={reviewScope === option.scope}
                onChange={() => onReviewScope(option.scope)}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium text-text">{option.title}</span>
                <span className="text-[12.5px] text-text-3">{option.about}</span>
              </span>
            </label>
          ))}
        </div>
        <p>
          {status.phase === 'stopped'
            ? 'Пройдёт одна итерация ревью, затем цикл остановится.'
            : 'Текущая итерация доработает, ревью пройдёт перед следующей.'}{' '}
          Код ревьюер не меняет; находки не ниже порога встанут задачами [review] в начало бэклога.
        </p>
        {first ? (
          <p className="text-text-3">
            Ревьюит {agentTitle(first.setup)} ({first.model}, усилие {first.effort})
            {queue.length > 1
              ? `; при лимите — ${queue
                  .slice(1)
                  .map(entry => `${agentTitle(entry.setup)} (${entry.model})`)
                  .join(', затем ')}`
              : ''}
            . Меняется в настройках проекта, раздел «Ревью кода».
          </p>
        ) : null}
      </div>
    );
  }
  if (kind === 'plan') {
    const byPm = config !== null && taskAuthor(config.workflow) === 'pm';
    return (
      <div className="flex flex-col gap-2">
        <p>
          Одна сессия планирования: {byPm ? 'продакт-менеджер' : 'агент'} изучит проект, сверит его
          с целями и допишет задачи в бэклог. Код он не меняет, после сессии цикл остановится.
        </p>
        <p className="text-text-3">
          Удобно перед запуском: посмотреть и поправить план, а потом запустить цикл.
          {config && !byPm ? ` Модель — ${config.models.plan.model}.` : ''}
          {byPm ? ' Модель — как у продакт-менеджера в приёмке.' : ''}
        </p>
      </div>
    );
  }
  const limits: string[] = [];
  if (config) {
    if (config.loop.maxIterationsPerRun > 0)
      limits.push(`${config.loop.maxIterationsPerRun} итераций`);
    if (config.loop.maxCostPerRunUsd > 0) limits.push(`расход $${config.loop.maxCostPerRunUsd}`);
    limits.push(`${config.loop.maxConsecutiveFails} неудач подряд`);
  }
  return (
    <div className="flex flex-col gap-2">
      <p>
        Агент будет брать задачи из бэклога одну за другой: правки и коммиты, затем проверки —
        итерация принимается или откатывается. Пустой бэклог он допишет сам.
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-text-2">
        {project ? <li>В бэклоге задач: {project.openTasks}</li> : null}
        {config ? (
          <li>
            {config.loop.branchMode === 'task'
              ? `Каждая задача — в своей ветке ${config.loop.git.taskBranchPattern}`
              : config.loop.branchMode === 'run'
                ? `Коммиты пойдут в новую ветку ${config.loop.branchPrefix}/… — основные ветки не тронуты`
                : 'Коммиты пойдут в текущие ветки репозиториев'}
          </li>
        ) : null}
        {limits.length > 0 ? <li>Остановится сам: {limits.join(', ')}</li> : null}
        {config ? (
          <li>
            {config.loop.stopOnLimit
              ? 'На лимите подписки всей очереди агентов — остановится'
              : 'На лимите подписки всей очереди агентов — дождётся сброса'}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

const STEER_OPTIONS: { mode: SteerMode; title: string; about: string }[] = [
  {
    mode: 'continue',
    title: 'Продолжить с текущими правками',
    about:
      'Claude продолжит ту же сессию и помнит сделанное; другие агенты начнут заново поверх правок',
  },
  {
    mode: 'revert',
    title: 'Откатить правки и начать заново',
    about:
      'Коммиты попытки уйдут в отдельную ветку, правки — в git stash; задача начнётся с чистого дерева',
  },
];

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
  const [steerText, setSteerText] = useState('');
  const [steerMode, setSteerMode] = useState<SteerMode>('continue');
  const steerAttachments = useAttachments(projectId);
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
  const abortIteration = useAction('loop.abortIteration');
  const steer = useAction('loop.steer');
  const stash = useAction('loop.discardDirty', () => [keys.tree(projectId)]);
  const tree = useWorkingTree(projectId, dirtyPrompt !== null);
  const startError =
    start.error ?? plan.error ?? review.error ?? abortIteration.error ?? steer.error;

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
          title="Независимый ревьюер проверит новые коммиты или весь проект; находки станут задачами">
          Ревью
        </Button>
        {!active ? (
          <>
            <Button
              icon={Lightbulb}
              busy={plan.isPending}
              disabled={disabled}
              onClick={() => setConfirm('plan')}
              title="Одна сессия планирования: агент допишет задачи в бэклог, код не меняет">
              Спланировать
            </Button>
            <Button
              variant="primary"
              icon={Play}
              busy={start.isPending}
              disabled={disabled}
              onClick={() => setConfirm('start')}
              title="Агент берёт задачи из бэклога одну за другой, пока цикл не остановят">
              Запустить цикл
            </Button>
          </>
        ) : (
          <>
            {pausing ? (
              <Button
                icon={FastForward}
                busy={skip.isPending}
                onClick={() => skip.mutate({ projectId })}>
                {status.phase === 'waiting-limit' ? 'Проверить лимит' : 'Пропустить паузу'}
              </Button>
            ) : null}
            {status.stopRequested ? (
              status.phase !== 'stopping' ? (
                <Button
                  icon={Undo2}
                  busy={cancel.isPending}
                  onClick={() => cancel.mutate({ projectId })}>
                  Не останавливать
                </Button>
              ) : null
            ) : (
              <Button
                icon={CircleStop}
                busy={stop.isPending}
                onClick={() => setConfirm('stop')}
                title="Текущая итерация доработает до конца">
                Остановить после итерации
              </Button>
            )}
            {(status.phase === 'working' || status.phase === 'fixing') && !status.stopRequested ? (
              <Button
                icon={MessageSquareReply}
                onClick={() => setSteerOpen(true)}
                title="Остановить агента на ходу и продолжить его сессию с твоим указанием">
                Поправить агента
              </Button>
            ) : null}
            {iterating && status.phase !== 'stopping' ? (
              <Button
                icon={SkipForward}
                onClick={() => setAbortConfirm(true)}
                title="Оборвать текущую итерацию и откатить её правки, цикл возьмёт следующую">
                Прервать итерацию
              </Button>
            ) : null}
            <IconButton
              icon={CircleStop}
              label="Остановить немедленно"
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
          <p className="font-semibold text-warn">В рабочих папках есть незакоммиченные правки</p>
          <ul className="mt-1.5 space-y-0.5 text-text-2">
            {dirtyRepos.map(repo => (
              <li key={repo.repo}>
                <span className="font-medium text-text">{repo.repo}</span>: {repo.dirty.length}{' '}
                файл(ов)
              </li>
            ))}
          </ul>
          <p className="mt-2 leading-relaxed text-text-2">
            {dirtyPrompt === 'plan' || dirtyPrompt === 'review'
              ? 'Ревью и планирование код не меняют, но ревьюер отличает свои правки от чужих по чистому дереву: убери правки в git stash.'
              : 'Агент может довести их как прерванную задачу, или правки уйдут в git stash и цикл начнёт с чистого дерева.'}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDirtyPrompt(null)}>
              Отмена
            </Button>
            <Button size="sm" onClick={() => setStashConfirm(true)}>
              Убрать в stash
            </Button>
            <Button
              size="sm"
              variant="primary"
              busy={start.isPending || plan.isPending}
              disabled={dirtyPrompt === 'review'}
              onClick={() => launch(dirtyPrompt, true)}>
              {dirtyPrompt === 'plan' ? 'Спланировать с правками' : 'Запустить с правками'}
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
        title={
          confirm === 'plan'
            ? 'Спланировать бэклог?'
            : confirm === 'review'
              ? 'Провести ревью кода?'
              : confirm === 'stop'
                ? 'Остановить после итерации?'
                : 'Запустить цикл?'
        }
        confirmLabel={
          confirm === 'plan'
            ? 'Спланировать'
            : confirm === 'review'
              ? 'Провести ревью'
              : confirm === 'stop'
                ? 'Остановить после итерации'
                : 'Запустить'
        }
        busy={start.isPending || plan.isPending || review.isPending || stop.isPending}
        onConfirm={() => {
          const kind = confirm;
          setConfirm(null);
          if (kind === 'stop') stop.mutate({ projectId, mode: 'soft' });
          else if (kind) launch(kind, false);
        }}>
        {confirm ? (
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
        title="Остановить цикл немедленно?"
        confirmLabel="Оставить правки"
        busy={stop.isPending && stop.variables.mode === 'now'}
        onConfirm={() =>
          stop.mutate({ projectId, mode: 'now' }, { onSettled: () => setHardStop(false) })
        }
        secondary={
          iterating
            ? {
                label: 'Откатить итерацию',
                busy: stop.isPending && stop.variables.mode === 'revert',
                onClick: () =>
                  stop.mutate(
                    { projectId, mode: 'revert' },
                    { onSettled: () => setHardStop(false) },
                  ),
              }
            : undefined
        }>
        Сессия агента и проверки прервутся. «Оставить правки» — незакоммиченное останется в рабочих
        папках: при следующем запуске его можно довести или убрать в stash.
        {iterating
          ? ' «Откатить итерацию» — коммиты итерации уйдут в ветку …-failed-N, правки в git stash, бэклог вернётся как был.'
          : ''}
      </ConfirmDialog>
      <ConfirmDialog
        open={stashConfirm}
        onOpenChange={setStashConfirm}
        title="Убрать правки в git stash?"
        confirmLabel="Убрать в stash"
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
        Правки в {dirtyRepos.map(repo => repo.repo).join(', ')} сохранятся в stash каждого
        репозитория, а цикл стартует с чистого дерева.
      </ConfirmDialog>
      <ConfirmDialog
        open={steerOpen}
        onOpenChange={setSteerOpen}
        title="Поправить агента"
        confirmLabel="Передать"
        tone="primary"
        busy={steer.isPending}
        confirmDisabled={
          (!steerText.trim() && steerAttachments.items.length === 0) || steerAttachments.uploading
        }
        onConfirm={() =>
          steer.mutate(
            {
              projectId,
              text: steerText.trim() || 'Смотри вложения',
              mode: steerMode,
              attachments: steerAttachments.items.map(item => item.file),
            },
            {
              onSettled: () => setSteerOpen(false),
              onSuccess: () => {
                setSteerText('');
                setSteerMode('continue');
                steerAttachments.clear();
              },
            },
          )
        }>
        <p>Агент остановится вместе с текущей командой и получит твоё указание.</p>
        <AttachDropZone attachments={steerAttachments}>
          <Textarea
            aria-label="Указание агенту"
            className="mt-3"
            rows={4}
            autoFocus
            placeholder="Например: 200 ботов не надо, хватит 100"
            value={steerText}
            onChange={event => setSteerText(event.target.value)}
          />
        </AttachDropZone>
        <div className="mt-2">
          <AttachBar projectId={projectId} attachments={steerAttachments} />
        </div>
        <div
          className="mt-3 flex flex-col gap-2"
          role="radiogroup"
          aria-label="Что делать с правками итерации">
          {STEER_OPTIONS.map(option => (
            <button
              key={option.mode}
              type="button"
              role="radio"
              aria-checked={steerMode === option.mode}
              disabled={option.mode === 'revert' && status.phase !== 'working'}
              onClick={() => setSteerMode(option.mode)}
              className="flex flex-col gap-0.5 rounded-lg border border-line bg-raised px-3 py-2 text-left transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 aria-checked:border-ink aria-checked:bg-ink-soft">
              <span className="text-[13px] font-medium">{option.title}</span>
              <span className="text-[12px] text-text-3">
                {option.mode === 'revert' && status.phase !== 'working'
                  ? 'Только пока агент работает над задачей, а не чинит проверку'
                  : option.about}
              </span>
            </button>
          ))}
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        open={abortConfirm}
        onOpenChange={setAbortConfirm}
        title="Прервать текущую итерацию?"
        confirmLabel="Прервать итерацию"
        busy={abortIteration.isPending}
        onConfirm={() =>
          abortIteration.mutate({ projectId }, { onSettled: () => setAbortConfirm(false) })
        }>
        Сессия агента и проверки оборвутся. Коммиты итерации уйдут в ветку …-failed-N, правки в git
        stash, бэклог вернётся как был. Неудачей это не считается: цикл сразу возьмёт задачу из
        бэклога. Чтобы агент не взялся за ту же задачу снова, поправь её в бэклоге.
      </ConfirmDialog>
    </div>
  );
}
