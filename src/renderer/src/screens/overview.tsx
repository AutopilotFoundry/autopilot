import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { ChevronDown, GitBranch, GitCommitHorizontal, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Trans } from 'react-i18next';

import { NOTE_SCOPES, noteScopeSchema } from '@shared/loop';
import type {
  IterationOutcome,
  IterationRecord,
  IterationUsage,
  IterationWork,
  NoteScope,
} from '@shared/loop';
import type { TaskStatus } from '@shared/tasks';

import { AgentFeed } from '../components/agent-feed';
import {
  AttachBar,
  AttachDropZone,
  AttachmentChip,
  useAttachments,
} from '../components/attachments';
import { useConfirm } from '../components/confirm';
import { AwaitingChecks } from '../components/human-check';
import { CommitPatchDialog, IterationReviewBar } from '../components/iteration-review';
import { KindMark, OutcomeBadge, OutcomeMark } from '../components/marks';
import { Pagination } from '../components/pagination';
import { ParallelBoard } from '../components/parallel-board';
import { SplitView, usePane } from '../components/resizable';
import type { PaneOptions } from '../components/resizable';
import { CHART_WINDOWS, fittingWindow, StripChart } from '../components/strip-chart';
import { Button, IconButton, SectionTitle, Select, Textarea } from '../components/ui';
import { WorkMarks, WorkMarksCompact } from '../components/work-marks';
import { call, errorText } from '../lib/api';
import { between, dateTime, time, usd } from '../lib/format';
import { intlTag, t } from '../lib/i18n';
import { useLiveAgentEvents } from '../lib/live';
import {
  keys,
  useAction,
  useBacklogItem,
  useIterationCounts,
  useIterationPage,
  useIterations,
  useNotes,
  useProject,
  useStats,
} from '../lib/queries';
import { useDebounced } from '../lib/use-debounced';
import { useNow } from '../lib/use-now';
import { iterationRole, iterationTitle, originLabel, outcomeMeta } from '../lib/vocabulary';

const HISTORY_PANE: PaneOptions = { initial: 380, min: 260, max: 720, collapsible: true };

export function OverviewScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const search = useSearch({ from: '/_app/projects/$projectId/' });
  const navigate = useNavigate({ from: '/projects/$projectId/' });
  const [chosenHours, setHours] = useState<number | null>(null);
  const now = useNow(15_000);
  const project = useProject(projectId);
  const iterations = useIterations(projectId);
  const recent = (iterations.data ?? []).filter(
    record => now - new Date(record.startedAt).getTime() < 72 * 3_600_000,
  );
  const hours = chosenHours ?? fittingWindow(recent, now);
  const stats = useStats(projectId, hours);
  const list = iterations.data ?? [];
  const running = list.find(record => record.outcome === 'running') ?? null;
  const typicalMs = running ? typicalDuration(list, running.kind) : null;
  // Поиск и фильтр истории живут здесь: выбранная итерация может быть старой, из догруженной страницы
  const [filter, setFilter] = useState<IterationOutcome | null>(null);
  const [query, setQuery] = useState('');
  const needle = useDebounced(query.trim(), 250);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  // Другой фильтр или поиск — с первой страницы
  const [pageKey, setPageKey] = useState(`${filter}|${needle}`);
  if (pageKey !== `${filter}|${needle}`) {
    setPageKey(`${filter}|${needle}`);
    setPage(0);
  }
  const pages = useIterationPage(projectId, filter, needle, page, pageSize);
  const paged = useMemo(() => pages.data?.items ?? [], [pages.data]);
  const selected =
    list.find(record => record.id === search.iteration) ??
    paged.find(record => record.id === search.iteration) ??
    running ??
    list[0] ??
    null;
  const select = (id: string): void => void navigate({ search: { iteration: id }, replace: true });
  const historyPane = usePane('overview.history', HISTORY_PANE);

  if (iterations.isSuccess && list.length === 0) {
    return (
      <FirstRun hasConfig={project.data?.config != null} openTasks={project.data?.openTasks ?? 0} />
    );
  }

  return (
    <div className="mx-auto flex max-w-[1400px] flex-col gap-6 px-8 py-5">
      {/* Полоска ленты и указания сжаты над историей: главное на экране — итерации, большая лента в «Аналитике» */}
      <div className="flex flex-col gap-3">
        <section
          aria-label={t('progress:strip')}
          className="chart-paper overflow-visible rounded-lg border border-line shadow-card">
          <div className="px-1 pt-1.5">
            <StripChart
              compact
              iterations={list}
              hours={hours}
              now={now}
              selectedId={selected?.id ?? null}
              onSelect={select}
            />
          </div>
          <StatsRow
            stats={stats.data}
            hours={hours}
            aside={
              <div
                className="flex rounded-md border border-line bg-raised p-0.5"
                role="group"
                aria-label={t('progress:window')}>
                {CHART_WINDOWS.map(option => (
                  <button
                    key={option.hours}
                    type="button"
                    aria-pressed={hours === option.hours}
                    onClick={() => setHours(option.hours)}
                    className="rounded px-2 py-0.5 text-[12px] text-text-2 transition-colors hover:text-text aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
                    {t(option.key)}
                  </button>
                ))}
              </div>
            }
          />
        </section>
        <NotesBox projectId={projectId} />
      </div>

      <AwaitingChecks projectId={projectId} />
      {project.data ? (
        <ParallelBoard
          projectId={projectId}
          status={project.data.status}
          slotCount={project.data.config?.parallel.slots ?? 1}
          hasEnvironment={Boolean(project.data.config?.parallel.start.trim())}
        />
      ) : null}

      <SplitView
        pane={historyPane}
        label={t('progress:listWidth')}
        restoreLabel={t('progress:iterations')}
        side={
          <section aria-labelledby="history-title" className="min-w-0">
            <SectionTitle>
              <span id="history-title">{t('progress:iterations')}</span>
            </SectionTitle>
            <IterationList
              projectId={projectId}
              records={paged}
              loaded={pages.isSuccess}
              page={page}
              pageSize={pageSize}
              total={pages.data?.total ?? 0}
              onPage={setPage}
              onPageSize={size => {
                setPageSize(size);
                setPage(0);
              }}
              filter={filter}
              onFilter={setFilter}
              query={query}
              onQuery={setQuery}
              selectedId={selected?.id ?? null}
              onSelect={select}
              now={now}
              typicalMs={typicalMs}
            />
          </section>
        }>
        {/* Колонка тянется на высоту списка итераций: в ней лента агента прилипает к верху при прокрутке */}
        <section aria-label={t('progress:iteration')} className="h-full min-w-0">
          {selected ? <IterationDetail record={selected} now={now} /> : null}
        </section>
      </SplitView>
    </div>
  );
}

// Указания агенту: строка ввода раскрывается при фокусе, очередь — под счётчиком.
// Цикл дописывает указания в промпт, разовые убирает после использования
function NotesBox({ projectId }: { projectId: string }) {
  const id = useId();
  const notes = useNotes(projectId);
  const add = useAction('notes.add', () => [keys.notes(projectId)]);
  const remove = useAction('notes.remove', () => [keys.notes(projectId)]);
  const confirm = useConfirm();
  const [text, setText] = useState('');
  const [scope, setScope] = useState<NoteScope>('next');
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(() => readQueueOpen(projectId));
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = (): void => {
    setOpen(!open);
    writeQueueOpen(projectId, !open);
  };
  const list = notes.data ?? [];
  const attachments = useAttachments(projectId);
  const active = focused || text.length > 0 || attachments.items.length > 0;
  const ready = (text.trim().length > 0 || attachments.items.length > 0) && !attachments.uploading;
  const submit = (): void => {
    if (!ready) return;
    add.mutate(
      {
        projectId,
        text: text.trim() || t('progress:seeAttachments'),
        scope,
        attachments: attachments.items.map(item => item.file),
      },
      {
        onSuccess: () => {
          setText('');
          attachments.clear();
        },
      },
    );
  };
  return (
    <section
      aria-label={t('progress:notes')}
      className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-2"
      onFocus={() => setFocused(true)}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <AttachDropZone attachments={attachments}>
            <Textarea
              aria-label={t('progress:newNote')}
              rows={active ? 3 : 1}
              placeholder={t('progress:notePlaceholder')}
              className="resize-none"
              value={text}
              onChange={event => setText(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit();
              }}
            />
          </AttachDropZone>
        </div>
        {list.length > 0 ? (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-controls={`${id}-queue`}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-text-2 hover:bg-surface hover:text-text">
            <span className="font-mono text-text tabular">{list.length}</span>
            {t('progress:queued')}
            <ChevronDown
              className={`size-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
        ) : null}
      </div>
      {active ? (
        <div className="flex items-start justify-end gap-2">
          <div className="mr-auto">
            <AttachBar projectId={projectId} attachments={attachments} />
          </div>
          {add.error ? (
            <span className="text-[12.5px] text-fail">{errorText(add.error)}</span>
          ) : null}
          <Select
            aria-label={t('progress:when')}
            className="w-[260px]"
            value={scope}
            onChange={event => setScope(noteScopeSchema.parse(event.target.value))}>
            {NOTE_SCOPES.map(option => (
              <option key={option} value={option}>
                {t(`progress:scope.${option}.label`)} — {t(`progress:scope.${option}.about`)}
              </option>
            ))}
          </Select>
          <Button
            size="sm"
            variant="primary"
            disabled={!ready}
            busy={add.isPending}
            onClick={submit}>
            {t('progress:add')}
          </Button>
        </div>
      ) : null}
      {list.length > 0 ? (
        <ul
          id={`${id}-queue`}
          hidden={!open}
          className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto border-t border-line px-1 pt-2">
          {list.map(note => (
            <li key={note.id} className="flex items-start gap-3 text-[13px]">
              <span className="mt-0.5 w-[150px] shrink-0 text-[12px] text-text-3">
                {t(`progress:scope.${note.scope}.label`)}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {/* Длинное указание свёрнуто в две строки, щелчок разворачивает и сворачивает */}
                <button
                  type="button"
                  onClick={() => setExpanded(expanded === note.id ? null : note.id)}
                  aria-expanded={expanded === note.id}
                  title={expanded === note.id ? t('progress:collapse') : t('progress:expand')}
                  className={`text-left whitespace-pre-wrap ${expanded === note.id ? '' : 'line-clamp-2'}`}>
                  {note.text}
                </button>
                {note.attachments.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {note.attachments.map(file => (
                      <AttachmentChip key={file} projectId={projectId} file={file} />
                    ))}
                  </div>
                ) : null}
              </div>
              <IconButton
                icon={X}
                label={t('progress:remove')}
                className="hover:text-fail"
                onClick={() =>
                  confirm.ask({
                    title: t('progress:removeTitle'),
                    body: t('progress:removeBody'),
                    confirmLabel: t('progress:removeConfirm'),
                    onConfirm: () => remove.mutate({ projectId, noteId: note.id }),
                  })
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
      {confirm.dialog}
    </section>
  );
}

function StatsRow({
  stats,
  hours,
  aside,
}: {
  stats:
    | {
        iterations: number;
        committed: number;
        rolledBack: number;
        empty: number;
        costUsd: number;
        commits: number;
      }
    | undefined;
  hours: number;
  aside: ReactNode;
}) {
  if (!stats) return <div className="h-10 border-t border-line" />;
  const items: { label: string; value: string; mark?: 'committed' | 'rolled-back' | 'empty' }[] = [
    {
      label: t('progress:statIterations', { count: stats.iterations }),
      value: String(stats.iterations),
    },
    { label: t('progress:statDone'), value: String(stats.committed), mark: 'committed' },
    {
      label: t('progress:statRollbacks', { count: stats.rolledBack }),
      value: String(stats.rolledBack),
      mark: 'rolled-back',
    },
    {
      label: t('progress:statEmpty', { count: stats.empty }),
      value: String(stats.empty),
      mark: 'empty',
    },
    {
      label: t('progress:statCommits', { count: stats.commits }),
      value: String(stats.commits),
    },
  ];
  return (
    <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-line bg-raised/70 px-4 py-1.5 text-[12.5px]">
      <dt className="sr-only">{t('progress:forHours', { hours })}</dt>
      {items.map(item => (
        <div key={item.label} className="flex items-center gap-1.5">
          {item.mark ? <OutcomeMark outcome={item.mark} size={10} /> : null}
          <dd className="font-mono font-semibold text-text tabular">{item.value}</dd>
          <span className="text-text-3">{item.label}</span>
        </div>
      ))}
      {stats.costUsd > 0 ? (
        <div className="ml-auto flex items-center gap-1.5 text-text-3">
          <span>{t('progress:spent')}</span>
          <dd className="font-mono text-text-2 tabular">{usd(stats.costUsd)}</dd>
        </div>
      ) : null}
      <div className={stats.costUsd > 0 ? '' : 'ml-auto'}>{aside}</div>
    </dl>
  );
}

const FILTERS: { outcome: IterationOutcome | null }[] = [
  { outcome: null },
  { outcome: 'committed' },
  { outcome: 'rolled-back' },
  { outcome: 'backlog-updated' },
  { outcome: 'empty' },
  { outcome: 'interrupted' },
];

function IterationList({
  projectId,
  records,
  loaded,
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  filter,
  onFilter,
  query,
  onQuery,
  selectedId,
  onSelect,
  now,
  typicalMs,
}: {
  projectId: string;
  typicalMs: number | null;
  records: IterationRecord[];
  loaded: boolean;
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
  filter: IterationOutcome | null;
  onFilter: (outcome: IterationOutcome | null) => void;
  query: string;
  onQuery: (query: string) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  now: number;
}) {
  // Счётчики по всей истории, а не по загруженным страницам
  const counts = useIterationCounts(projectId);
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-raised shadow-card">
      <div className="border-b border-line px-2.5 pt-2.5">
        <input
          type="search"
          value={query}
          onChange={event => onQuery(event.target.value)}
          placeholder={t('progress:search')}
          aria-label={t('progress:searchLabel')}
          className="h-8 w-full rounded-md border border-line bg-sunken px-2.5 text-[13px] placeholder:text-text-3 focus:border-ink focus:outline-none"
        />
      </div>
      <div
        className="scrollbar-none flex gap-1 overflow-x-auto border-b border-line px-2.5 py-2 whitespace-nowrap"
        role="group"
        aria-label={t('progress:filterLabel')}>
        {FILTERS.map(option => {
          const count = counts.data
            ? option.outcome === null
              ? counts.data.total
              : counts.data[option.outcome]
            : null;
          if (option.outcome !== null && count === 0) return null;
          return (
            <button
              key={option.outcome ?? 'all'}
              type="button"
              aria-pressed={filter === option.outcome}
              onClick={() => onFilter(option.outcome)}
              className="flex items-center gap-1.5 rounded px-2 py-1 text-[12px] text-text-2 transition-colors hover:bg-surface hover:text-text aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
              {option.outcome ? <OutcomeMark outcome={option.outcome} size={9} /> : null}
              {t(`progress:filter.${option.outcome ?? 'all'}`)}
              {count !== null ? (
                <span className="font-mono text-[11px] text-text-3 tabular">{count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
      {loaded && records.length === 0 ? (
        <p className="px-4 py-6 text-center text-[13px] text-text-3">{t('progress:none')}</p>
      ) : null}
      <ol className="divide-y divide-line">
        {records.map(record => {
          const active = record.id === selectedId;
          // Ключ с итогом: когда итерация завершается, строка монтируется заново и вспыхивает цветом итога
          const fresh =
            record.finishedAt !== null &&
            Date.now() - new Date(record.finishedAt).getTime() < ARRIVE_WINDOW_MS;
          return (
            <li
              key={`${record.id}-${record.outcome}`}
              className={fresh ? 'arrive' : undefined}
              data-tone={outcomeMeta(record.outcome).tone}>
              <button
                type="button"
                onClick={() => onSelect(record.id)}
                aria-current={active || undefined}
                className={`flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors ${active ? 'bg-ink-soft' : 'hover:bg-surface'}`}>
                <span
                  className={`mt-1 ${active || record.outcome === 'running' ? '' : 'opacity-45'}`}>
                  <KindMark kind={record.kind} outcome={record.outcome} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="font-mono text-[12px] text-text-3 tabular">
                      {t('ui:number', { number: record.number })}
                    </span>
                    <span
                      className={`min-w-0 truncate text-[13px] ${iterationTitle(record).known ? 'font-medium' : 'text-text-2'}`}>
                      {iterationTitle(record).text}
                    </span>
                  </span>
                  <span className="mt-0.5 flex min-w-0 flex-wrap gap-x-1.5 gap-y-1 text-[12px] text-text-3">
                    <span className="shrink-0 rounded bg-sunken px-1.5 text-text-2">
                      {iterationRole(record)}
                    </span>
                    {record.work ? <WorkMarksCompact work={record.work} /> : null}
                    {record.work?.subtask ? (
                      <span className="min-w-0 truncate" title={record.work.itemTitle}>
                        ↳ {record.work.itemTitle}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 flex gap-3 text-[12px] text-text-3">
                    <span>{time(record.startedAt)}</span>
                    <span className="tabular">
                      {between(record.startedAt, record.finishedAt, now)}
                    </span>
                    {record.commits.length > 0 ? (
                      <span>{t('progress:commits', { count: record.commits.length })}</span>
                    ) : null}
                    {record.fixAttempts > 0 ? (
                      <span className="text-warn">
                        {t('progress:fixes', { count: record.fixAttempts })}
                      </span>
                    ) : null}
                  </span>
                  {record.outcome === 'running' && typicalMs !== null ? (
                    <RunProgress
                      elapsedMs={now - new Date(record.startedAt).getTime()}
                      typicalMs={typicalMs}
                    />
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <Pagination
        page={page}
        total={total}
        size={pageSize}
        onPage={onPage}
        onSize={onPageSize}
        className="border-t border-line"
      />
    </div>
  );
}

function IterationDetail({ record, now }: { record: IterationRecord; now: number }) {
  const live = useLiveAgentEvents(record.outcome === 'running' ? record.id : null);
  const saved = useQuery({
    queryKey: keys.events(record.id),
    queryFn: () => call('iterations.events', { iterationId: record.id }),
    enabled: record.outcome !== 'running',
  });
  // Идущая итерация: сохранённый лог до открытия окна плюс живой хвост
  const history = useQuery({
    queryKey: [...keys.events(record.id), 'before-live'],
    queryFn: () => call('iterations.events', { iterationId: record.id }),
    enabled: record.outcome === 'running',
    staleTime: Infinity,
  });
  const events = useMemo(() => {
    if (record.outcome !== 'running') return saved.data ?? [];
    const base = history.data ?? [];
    const lastAt = base.at(-1)?.at ?? '';
    return [...base, ...live.filter(event => event.at > lastAt)];
  }, [record.outcome, saved.data, history.data, live]);

  return (
    <article className="flex h-full flex-col gap-4">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-mono text-[15px] font-semibold tabular">
            {t('ui:number', { number: record.number })}
          </h2>
          <OutcomeBadge outcome={record.outcome} />
          <span className="text-[12.5px] text-text-3">
            {dateTime(record.startedAt)} · {between(record.startedAt, record.finishedAt, now)}
          </span>
        </div>
        <p
          className={`max-w-[80ch] text-[14.5px] leading-relaxed ${iterationTitle(record).known ? 'font-medium' : 'text-text-2'}`}>
          {iterationTitle(record).text}
        </p>
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[12.5px] text-text-3">
          <div className="flex gap-1">
            <dt>{t('progress:model')}</dt>
            <dd className="font-mono text-text-2">
              {record.model}, {record.effort}
            </dd>
          </div>
          {record.fixAttempts > 0 ? (
            <div className="flex gap-1">
              <dt>{t('progress:fixesLabel')}</dt>
              <dd className="font-mono text-warn">{record.fixAttempts}</dd>
            </div>
          ) : null}
          {record.agent ? (
            <div className="flex gap-1">
              <dt>{t('progress:agent')}</dt>
              <dd className="text-text-2">{record.agent}</dd>
            </div>
          ) : null}
          {record.turns !== null ? (
            <div className="flex gap-1">
              <dt>{t('progress:turns')}</dt>
              <dd className="font-mono text-text-2 tabular">{record.turns}</dd>
            </div>
          ) : null}
          {record.costUsd !== null ? (
            <div className="flex gap-1">
              <dt>{t('progress:cost')}</dt>
              <dd className="font-mono text-text-2 tabular">{usd(record.costUsd)}</dd>
            </div>
          ) : null}
          {record.branch ? (
            <div className="flex items-center gap-1">
              <GitBranch className="size-3.5" aria-hidden />
              <dd className="font-mono">{record.branch}</dd>
            </div>
          ) : null}
        </dl>
      </header>

      {record.work ? <IterationTask projectId={record.projectId} work={record.work} /> : null}

      {record.usage ? <UsageReport usage={record.usage} costUsd={record.costUsd} /> : null}

      {record.reason && record.outcome !== 'committed' ? (
        <div
          className={`rounded-lg border p-3 ${record.outcome === 'rolled-back' ? 'border-fail/35 bg-fail-soft' : 'border-line bg-sunken'}`}>
          <p
            className={`mb-1.5 text-[12.5px] font-semibold ${record.outcome === 'rolled-back' ? 'text-fail' : 'text-text-2'}`}>
            {record.outcome === 'rolled-back' ? t('progress:whyRollback') : t('progress:reason')}
          </p>
          {record.outcome === 'rolled-back' ? (
            <pre className="max-h-64 overflow-auto font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-text-2">
              {record.reason}
            </pre>
          ) : (
            <p className="max-w-[72ch] text-[13px] leading-relaxed text-text-2">{record.reason}</p>
          )}
          {record.failedBranch ? (
            <p className="mt-2 text-[12.5px] text-text-2">
              <Trans
                t={t}
                i18nKey="progress:savedIn"
                values={{ branch: record.failedBranch }}
                components={{ b: <span className="font-mono text-text" /> }}
              />
            </p>
          ) : null}
        </div>
      ) : null}

      <IterationReviewBar record={record} />

      {record.commits.some(commit => commit.sha) ? (
        <IterationFiles iterationId={record.id} />
      ) : null}

      {record.commits.length > 0 && !record.commits.some(commit => commit.sha) ? (
        <ul className="flex flex-col gap-1 rounded-lg border border-line bg-raised p-3 shadow-card">
          {record.commits.map((commit, index) => (
            <li
              key={`${commit.repo}-${commit.sha || index}`}
              className="flex min-w-0 items-baseline gap-2.5 text-[13px]">
              <GitCommitHorizontal
                className="size-3.5 shrink-0 translate-y-0.5 text-ok"
                aria-hidden
              />
              <span className="shrink-0 font-medium">{commit.repo}</span>
              {commit.sha ? (
                <span className="shrink-0 font-mono text-[12px] text-text-3">
                  {commit.sha.slice(0, 8)}
                </span>
              ) : null}
              <span className="min-w-0 truncate text-text-2">{commit.subject}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <AgentFeed
        sticky
        events={events}
        live={record.outcome === 'running'}
        emptyText={
          saved.isPending && record.outcome !== 'running'
            ? t('progress:readingLog')
            : t('progress:noLog')
        }
      />
    </article>
  );
}

const SUBTASK_MARK: Record<TaskStatus, string> = { open: '·', done: '✓', blocked: '✗' };

// Задача итерации: её состояние сейчас и подзадачи — какая из них шла в этой итерации и кто её поставил.
// Название открывает задачу в бэклоге в любом статусе
function IterationTask({ projectId, work }: { projectId: string; work: IterationWork }) {
  const item = useBacklogItem(projectId, work.itemId);
  const current = item.data ?? null;
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-3 shadow-card">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[12px] text-text-3">{t('progress:task')}</span>
        <Link
          to="/projects/$projectId/backlog"
          params={{ projectId }}
          search={{ item: work.itemId }}
          className="min-w-0 text-[13.5px] font-medium text-ink hover:underline">
          {current?.title ?? work.itemTitle}
        </Link>
        {current ? (
          <span className="text-[12px] text-text-3">
            {t(`progress:status.${current.status}`)}
            {current.requirements.length > 0
              ? t('progress:requirements', { count: current.requirements.length })
              : ''}
            {current.pmReturns + current.reviewReturns > 0
              ? t('progress:returns', { pm: current.pmReturns, review: current.reviewReturns })
              : ''}
          </span>
        ) : item.isSuccess ? (
          <span className="text-[12px] text-text-3">{t('progress:deleted')}</span>
        ) : null}
      </div>
      {current && current.subtasks.length > 0 ? (
        <ol className="flex flex-col gap-0.5">
          {current.subtasks.map(subtask => {
            const active = subtask.id === work.subtask?.id;
            return (
              <li
                key={subtask.id}
                aria-current={active || undefined}
                className={`flex items-baseline gap-2 rounded px-1.5 py-0.5 text-[12.5px] ${active ? 'bg-ink-soft text-text' : 'text-text-2'}`}>
                <span className="w-3 shrink-0 font-mono text-text-3">
                  {SUBTASK_MARK[subtask.status]}
                </span>
                <span className="min-w-0 flex-1">{subtask.title}</span>
                <span className="shrink-0 text-[11.5px] text-text-3">
                  {originLabel(subtask.origin)}
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
      <WorkMarks projectId={projectId} work={work} merge={current?.merge ?? null} />
    </section>
  );
}

// Файлы итерации по коммитам: статистика git, без текста правок
function IterationFiles({ iterationId }: { iterationId: string }) {
  const diff = useQuery({
    queryKey: keys.diff(iterationId),
    queryFn: () => call('iterations.diff', { iterationId }),
    staleTime: Infinity,
  });
  const [openSha, setOpenSha] = useState<string | null>(null);
  if (!diff.data) return <div className="h-16 animate-pulse rounded-lg bg-raised" aria-busy />;
  return (
    <>
      <CommitPatchDialog iterationId={iterationId} sha={openSha} onClose={() => setOpenSha(null)} />
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-raised shadow-card">
        {diff.data.map(commit => (
          <li key={`${commit.repo}-${commit.sha}`} className="px-3.5 py-2.5">
            <button
              type="button"
              onClick={() => setOpenSha(commit.sha)}
              title={t('progress:showChanges')}
              className="flex w-full min-w-0 items-baseline gap-2.5 rounded text-left text-[13px] hover:text-ink">
              <GitCommitHorizontal
                className="size-3.5 shrink-0 translate-y-0.5 text-ok"
                aria-hidden
              />
              <span className="shrink-0 font-medium">{commit.repo}</span>
              <span className="shrink-0 font-mono text-[12px] text-text-3">
                {commit.sha.slice(0, 8)}
              </span>
              <span className="min-w-0 truncate text-text-2">{commit.subject}</span>
            </button>
            {commit.files.length > 0 ? (
              <ul className="mt-1.5 flex flex-col gap-0.5 pl-6">
                {commit.files.slice(0, 30).map(file => (
                  <li
                    key={file.path}
                    className="flex min-w-0 items-baseline gap-3 font-mono text-[12px]">
                    <span className="w-20 shrink-0 text-right tabular">
                      <span className="text-ok">+{file.added}</span>{' '}
                      <span className="text-fail">−{file.removed}</span>
                    </span>
                    <span className="min-w-0 truncate text-text-2" title={file.path}>
                      {file.path}
                    </span>
                  </li>
                ))}
                {commit.files.length > 30 ? (
                  <li className="text-[12px] text-text-3">
                    {t('progress:moreFiles', { count: commit.files.length - 30 })}
                  </li>
                ) : null}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function FirstRun({ hasConfig, openTasks }: { hasConfig: boolean; openTasks: number }) {
  return (
    <div className="mx-auto flex max-w-[640px] flex-col gap-4 px-8 py-16">
      <div className="chart-paper h-24 rounded-lg border border-line" aria-hidden>
        <svg width="100%" height="96" preserveAspectRatio="none" viewBox="0 0 600 96">
          <line x1="0" x2="600" y1="70" y2="70" stroke="var(--line-strong)" strokeWidth="1.25" />
          <circle cx="24" cy="70" r="4.5" fill="var(--ink)" />
        </svg>
      </div>
      <h2 className="text-[17px] font-semibold">{t('progress:emptyTitle')}</h2>
      <p className="text-[14px] leading-relaxed text-text-2">
        {hasConfig
          ? openTasks > 0
            ? t('progress:emptyTasks', { count: openTasks })
            : t('progress:emptyBacklog')
          : t('progress:fixConfig')}
      </p>
    </div>
  );
}

const ARRIVE_WINDOW_MS = 20_000;
const TYPICAL_SAMPLE = 20;

// Обычная длительность итерации этого вида: медиана последних завершённых. null — истории ещё мало
function typicalDuration(list: IterationRecord[], kind: IterationRecord['kind']): number | null {
  const durations = list
    .filter(record => record.kind === kind && record.finishedAt !== null)
    .slice(0, TYPICAL_SAMPLE)
    .map(
      record => new Date(record.finishedAt ?? 0).getTime() - new Date(record.startedAt).getTime(),
    )
    .sort((a, b) => a - b);
  if (durations.length < 3) return null;
  return durations[Math.floor(durations.length / 2)] ?? null;
}

// Полоса идущей итерации против обычной длительности: сразу видно, укладывается ли она или затянулась
function RunProgress({ elapsedMs, typicalMs }: { elapsedMs: number; typicalMs: number }) {
  const ratio = elapsedMs / typicalMs;
  const late = ratio > 1;
  const minutes = Math.max(1, Math.round(typicalMs / 60_000));
  return (
    <span className="mt-1.5 flex items-center gap-2" title={t('progress:typical', { minutes })}>
      <span className="relative h-1 flex-1 overflow-hidden rounded-full bg-sunken">
        <span
          className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ${late ? 'bg-warn' : 'bg-ink'}`}
          style={{ width: `${Math.min(ratio, 1) * 100}%` }}
        />
        <span
          className="progress-sheen absolute inset-y-0 left-0 w-1/3 bg-linear-to-r from-transparent via-white/25 to-transparent"
          aria-hidden
        />
      </span>
      <span className={`font-mono text-[11px] tabular ${late ? 'text-warn' : 'text-text-3'}`}>
        {late ? t('progress:late', { ratio: ratio.toFixed(1) }) : t('progress:approx', { minutes })}
      </span>
    </span>
  );
}

// Раскрыта ли очередь указаний — удобство одного зрителя, помнится по проекту в браузерном хранилище
const NOTES_QUEUE_KEY = 'overview.notes.queue';

function readQueueOpen(projectId: string): boolean {
  try {
    return localStorage.getItem(`${NOTES_QUEUE_KEY}.${projectId}`) === '1';
  } catch {
    return false;
  }
}

function writeQueueOpen(projectId: string, open: boolean): void {
  try {
    localStorage.setItem(`${NOTES_QUEUE_KEY}.${projectId}`, open ? '1' : '0');
  } catch {
    // Хранилище недоступно: очередь просто откроется свёрнутой
  }
}

// Отчёт о расходе итерации: по моделям (основная, субагенты, служебная), кэш и пик контекста.
// Счёт берётся из того, что агент сам сообщил в потоке сессии: отдельных запросов к модели нет
function UsageReport({ usage, costUsd }: { usage: IterationUsage; costUsd: number | null }) {
  const models = [...usage.models].sort(
    (a, b) => b.outputTokens + b.cacheWriteTokens - (a.outputTokens + a.cacheWriteTokens),
  );
  const total = models.reduce(
    (sum, model) => ({
      input: sum.input + model.inputTokens,
      output: sum.output + model.outputTokens,
      read: sum.read + model.cacheReadTokens,
      write: sum.write + model.cacheWriteTokens,
    }),
    { input: 0, output: 0, read: 0, write: 0 },
  );
  const all = total.input + total.read + total.write;
  const cached = all > 0 ? total.read / all : 0;
  const fill =
    usage.peakContext !== null && usage.contextWindow
      ? usage.peakContext / usage.contextWindow
      : null;
  return (
    <section
      aria-label={t('progress:usage')}
      className="flex flex-col gap-3 rounded-lg border border-line bg-raised p-3">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-3">
        <UsageFigure
          label={t('progress:costLabel')}
          value={costUsd !== null ? usd(costUsd) : '—'}
        />
        <UsageFigure label={t('progress:output')} value={tokens(total.output)} />
        <UsageFigure
          label={t('progress:read')}
          value={tokens(all)}
          hint={t('progress:fromCache', { percent: Math.round(cached * 100) })}
        />
        <UsageFigure
          label={t('progress:peak')}
          value={usage.peakContext !== null ? tokens(usage.peakContext) : '—'}
          hint={
            fill !== null ? t('progress:ofWindow', { percent: Math.round(fill * 100) }) : undefined
          }
          tone={fill !== null && fill > 0.85 ? 'warn' : undefined}
        />
        <UsageFigure
          label={t('progress:requests')}
          value={String(usage.requests)}
          hint={t('progress:sessions', { count: usage.sessions })}
        />
      </div>
      {fill !== null ? (
        <span
          className="relative h-1 overflow-hidden rounded-full bg-sunken"
          title={t('progress:peakTitle')}>
          <span
            className={`absolute inset-y-0 left-0 rounded-full ${fill > 0.85 ? 'bg-warn' : 'bg-ink'}`}
            style={{ width: `${Math.min(fill, 1) * 100}%` }}
          />
        </span>
      ) : null}
      {models.length > 0 ? (
        <table className="w-full text-[12px]">
          <thead className="text-left text-text-3">
            <tr>
              <th className="py-1 font-normal">{t('progress:colModel')}</th>
              <th className="py-1 text-right font-normal">{t('progress:colInput')}</th>
              <th className="py-1 text-right font-normal">{t('progress:colCached')}</th>
              <th className="py-1 text-right font-normal">{t('progress:colCacheWrite')}</th>
              <th className="py-1 text-right font-normal">{t('progress:colOutput')}</th>
              <th className="py-1 text-right font-normal">{t('progress:colCost')}</th>
            </tr>
          </thead>
          <tbody className="font-mono text-text-2 tabular">
            {models.map(model => (
              <tr key={model.model} className="border-t border-line">
                <td className="py-1 pr-2 font-sans text-text">{model.model}</td>
                <td className="py-1 text-right">{tokens(model.inputTokens)}</td>
                <td className="py-1 text-right">{tokens(model.cacheReadTokens)}</td>
                <td className="py-1 text-right">{tokens(model.cacheWriteTokens)}</td>
                <td className="py-1 text-right">{tokens(model.outputTokens)}</td>
                <td className="py-1 text-right">
                  {model.costUsd !== null ? usd(model.costUsd) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

function UsageFigure({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'warn';
}) {
  return (
    <div className="flex flex-col">
      <span className="text-[11.5px] text-text-3">{label}</span>
      <span className={`font-mono text-[15px] tabular ${tone === 'warn' ? 'text-warn' : ''}`}>
        {value}
      </span>
      {hint ? <span className="text-[11px] text-text-3">{hint}</span> : null}
    </div>
  );
}

// Токены коротко по языку интерфейса: 950, 48,4 тыс. или 48.4K
function tokens(count: number): string {
  return new Intl.NumberFormat(intlTag(), {
    notation: 'compact',
    maximumFractionDigits: count < 10_000 ? 1 : 0,
  }).format(count);
}
