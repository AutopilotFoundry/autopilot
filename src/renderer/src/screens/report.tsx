import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { Check, Copy, GitBranch, GitCommitHorizontal, Share2, Sparkles, X } from 'lucide-react';
import { useState } from 'react';

import { parseBacklog } from '@shared/backlog';
import type { ProjectReport, ReportRange } from '@shared/report';

import { useHintDismissal } from '../components/hint';
import { MarkdownText } from '../components/markdown-text';
import { OutcomeMark } from '../components/marks';
import { ShareDialog } from '../components/share-dialog';
import { Banner, Button, IconButton, Readout, Readouts, SectionTitle } from '../components/ui';
import { call, errorText } from '../lib/api';
import { dateTime, duration, usd } from '../lib/format';
import { t } from '../lib/i18n';
import { keys, useProject } from '../lib/queries';
import { reportNumbers } from '../lib/share-card';

// С какого числа сделанных задач отчёт сам предлагает поделиться результатом
const SHARE_OFFER_TASKS = 3;

const RANGES: { range: ReportRange }[] = [
  { range: 'since-last' },
  { range: 'last-run' },
  { range: '24h' },
  { range: '7d' },
];

export function ReportScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const search = useSearch({ from: '/_app/projects/$projectId/report' });
  const navigate = useNavigate({ from: '/projects/$projectId/report' });
  const range = search.range ?? 'since-last';
  const client = useQueryClient();
  const project = useProject(projectId);
  const report = useQuery({
    queryKey: keys.report(projectId, range),
    queryFn: () => call('reports.build', { projectId, range }),
  });
  const summarize = useMutation({
    mutationFn: () => call('reports.summarize', { projectId, range }),
    onSuccess: next => client.setQueryData(keys.report(projectId, range), next),
  });
  const markSeen = useMutation({
    mutationFn: (to: string) => call('reports.markSeen', { projectId, to }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['report', projectId] }),
  });
  const summaryModel = project.data?.config?.models.summary;
  const [sharing, setSharing] = useState(false);
  const shareable = report.data ? reportNumbers(report.data).tasks > 0 : false;

  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-6 px-8 py-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex rounded-md border border-line bg-raised p-0.5"
          role="group"
          aria-label={t('stats:rangeLabel')}>
          {RANGES.map(option => (
            <button
              key={option.range}
              type="button"
              aria-pressed={range === option.range}
              onClick={() => void navigate({ search: { range: option.range }, replace: true })}
              className="rounded px-3 py-1.5 text-[13px] text-text-2 transition-colors hover:text-text aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
              {t(`stats:range.${option.range}`)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {range === 'since-last' && report.data && report.data.iterations > 0 ? (
            <Button
              icon={Check}
              busy={markSeen.isPending}
              onClick={() => markSeen.mutate(report.data.to)}
              title={t('stats:readTitle')}>
              {t('stats:read')}
            </Button>
          ) : null}
          <Button
            icon={Share2}
            disabled={!shareable}
            title={shareable ? undefined : t('stats:share.empty')}
            onClick={() => setSharing(true)}>
            {t('stats:share.open')}
          </Button>
          <Button
            icon={Sparkles}
            busy={summarize.isPending}
            disabled={!report.data || report.data.iterations === 0 || report.data.summary !== null}
            onClick={() => summarize.mutate()}
            title={
              summaryModel ? t('stats:summaryTitle', { model: summaryModel.model }) : undefined
            }>
            {report.data?.summary ? t('stats:summaryReady') : t('stats:summarize')}
          </Button>
        </div>
      </div>

      {report.isError ? (
        <Banner tone="fail" title={t('stats:buildFailed')}>
          {errorText(report.error)}
        </Banner>
      ) : null}
      {summarize.isError ? (
        <Banner tone="fail" title={t('stats:summaryFailed')}>
          {errorText(summarize.error)}
        </Banner>
      ) : null}
      {report.isPending ? (
        <div className="h-40 animate-pulse rounded-lg bg-raised" aria-busy />
      ) : null}
      {report.data && reportNumbers(report.data).tasks >= SHARE_OFFER_TASKS ? (
        <ShareOffer
          key={report.data.to}
          tasks={reportNumbers(report.data).tasks}
          workMs={report.data.workMs}
          onShare={() => setSharing(true)}
        />
      ) : null}
      {report.data ? <ReportBody report={report.data} /> : null}
      {report.data && project.data ? (
        <ShareDialog
          open={sharing}
          onOpenChange={setSharing}
          projectId={projectId}
          projectName={project.data.name}
          range={range}
          report={report.data}
        />
      ) : null}
    </div>
  );
}

function ReportBody({ report }: { report: ProjectReport }) {
  // Заблокированные за период — строки "- [!]": название и причина, как у сделанных
  const blockedTasks = parseBacklog(report.blocked).map(task =>
    [task.title, task.body].filter(Boolean).join(' — '),
  );
  if (report.iterations === 0) {
    return (
      <div className="rounded-lg border border-dashed border-line px-6 py-10 text-center">
        <p className="text-[15px] font-medium">{t('stats:empty')}</p>
        <p className="mt-1 text-[13px] text-text-2">
          {t('stats:emptyHint', { from: dateTime(report.from), to: dateTime(report.to) })}
        </p>
      </div>
    );
  }
  return (
    <>
      <p className="text-[13px] text-text-3">
        {dateTime(report.from)} — {dateTime(report.to)}
      </p>
      <Readouts>
        <Readout
          label={t('stats:iterations', { count: report.iterations })}
          value={String(report.iterations)}
        />
        <Readout
          label={t('stats:done')}
          value={String(report.outcomes.committed)}
          mark={<OutcomeMark outcome="committed" size={10} />}
        />
        <Readout
          label={t('stats:rollbacks', { count: report.outcomes['rolled-back'] })}
          value={String(report.outcomes['rolled-back'])}
          mark={<OutcomeMark outcome="rolled-back" size={10} />}
        />
        <Readout
          label={t('stats:plan')}
          value={String(report.outcomes['backlog-updated'])}
          mark={<OutcomeMark outcome="backlog-updated" size={10} />}
        />
        <Readout label={t('stats:working')} value={duration(report.workMs)} />
        {report.costUsd > 0 ? (
          <Readout label={t('stats:spent')} value={usd(report.costUsd)} />
        ) : null}
      </Readouts>

      {report.summary ? (
        <section aria-labelledby="summary-title" className="rounded-lg bg-ink-soft/60 px-5 py-4">
          <div className="mb-2 flex items-center gap-2 text-[12px] text-text-3">
            <Sparkles className="size-3.5 text-ink" aria-hidden />
            <h2 id="summary-title" className="font-medium text-ink">
              {t('stats:summary')}
            </h2>
            <span>
              · {report.summary.model} · {dateTime(report.summary.createdAt)}
              {report.summary.costUsd !== null ? ` · ${usd(report.summary.costUsd)}` : ''}
            </span>
          </div>
          <MarkdownText
            text={report.summary.text}
            className="max-w-[80ch] text-[14px] leading-relaxed"
          />
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-8">
          <section aria-labelledby="done-title">
            <SectionTitle>
              <span id="done-title">{t('stats:doneTitle')}</span>
            </SectionTitle>
            {report.doneTasks.length === 0 ? (
              <p className="text-[13px] text-text-3">{t('stats:noDone')}</p>
            ) : (
              <Collapsible
                items={report.doneTasks}
                limit={12}
                render={(task, index) => <DoneTask key={`${task}-${index}`} task={task} />}
              />
            )}
          </section>
          <section aria-labelledby="commits-title">
            <SectionTitle>
              <span id="commits-title">{t('stats:commits')}</span>
            </SectionTitle>
            <div className="flex flex-col gap-3">
              {report.commits.map(group => (
                <CommitGroup key={group.repo} repo={group.repo} subjects={group.subjects} />
              ))}
              {report.commits.length === 0 ? (
                <p className="text-[13px] text-text-3">{t('stats:noCommits')}</p>
              ) : null}
            </div>
          </section>
        </div>
        <div className="flex min-w-0 flex-col gap-8">
          {report.rollbacks.length > 0 ? (
            <section aria-labelledby="rollbacks-title">
              <SectionTitle>
                <span id="rollbacks-title">{t('stats:rollbacksTitle')}</span>
              </SectionTitle>
              <ul className="flex flex-col gap-2">
                {report.rollbacks.map(rollback => (
                  <li key={rollback.number} className="rounded-lg bg-fail-soft/70 px-4 py-3">
                    <p className="text-[13px] font-medium">
                      <span className="font-mono text-text-3">
                        {t('ui:number', { number: rollback.number })}
                      </span>{' '}
                      {rollback.task ?? t('stats:noTask')}
                    </p>
                    <pre className="mt-1 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-text-2">
                      {rollback.reason}
                    </pre>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {report.branches.length > 0 ? (
            <section aria-labelledby="branches-title">
              <SectionTitle>
                <span id="branches-title">{t('stats:branches')}</span>
              </SectionTitle>
              <Collapsible
                items={[...report.branches].reverse()}
                limit={5}
                render={branch => <BranchRow key={branch} branch={branch} />}
              />
            </section>
          ) : null}
          {blockedTasks.length > 0 ? (
            <section aria-labelledby="blocked-title">
              <SectionTitle>
                <span id="blocked-title">{t('stats:blocked')}</span>
              </SectionTitle>
              <Collapsible
                items={blockedTasks}
                limit={6}
                render={(task, index) => (
                  <DoneTask key={`${task}-${index}`} task={task} outcome="rolled-back" />
                )}
              />
            </section>
          ) : null}
          <MemorySection id="decisions" title={t('stats:decisions')} text={report.decisions} />
          <MemorySection id="analysis" title={t('stats:analysis')} text={report.analysis} />
          <section aria-labelledby="next-title">
            <SectionTitle>
              <span id="next-title">{t('stats:next')}</span>
            </SectionTitle>
            <p className="text-[13.5px] leading-relaxed">
              {report.nextTask ?? t('stats:nextEmpty')}
              <span className="text-text-3">
                {t('stats:openTasks', { count: report.openTasks })}
              </span>
            </p>
          </section>
        </div>
      </div>
    </>
  );
}

// Задача бэклога в отчёте: название до « — » крупно, остальное (DoD, файлы, репозитории) раскрывается по клику
function DoneTask({
  task,
  outcome = 'committed',
}: {
  task: string;
  outcome?: 'committed' | 'rolled-back';
}) {
  const [open, setOpen] = useState(false);
  const cut = task.search(/ — |\. |: | \(/);
  const title = (cut > 0 ? task.slice(0, cut) : task).replaceAll('`', '');
  const details = cut > 0 ? task.slice(cut).replace(/^( — |\. |: )/, '') : '';
  return (
    <li className="flex gap-2.5 text-[13.5px] leading-snug">
      <span className="mt-1">
        <OutcomeMark outcome={outcome} size={10} />
      </span>
      <div className="min-w-0">
        {details ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="text-left hover:text-ink">
            {title}
          </button>
        ) : (
          <span>{title}</span>
        )}
        {open ? (
          <p className="mt-1 text-[12.5px] leading-relaxed break-words text-text-3">{details}</p>
        ) : null}
      </div>
    </li>
  );
}

// Длинный список показывает первые limit строк и кнопку «ещё»
function Collapsible<T>({
  items,
  limit,
  render,
}: {
  items: T[];
  limit: number;
  render: (item: T, index: number) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, limit);
  return (
    <>
      <ul className="flex flex-col gap-2">{shown.map(render)}</ul>
      {items.length > limit ? (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="mt-2 self-start text-[12.5px] text-ink hover:underline">
          {open ? t('stats:collapse') : t('stats:more', { count: items.length - limit })}
        </button>
      ) : null}
    </>
  );
}

function CommitGroup({ repo, subjects }: { repo: string; subjects: string[] }) {
  const [open, setOpen] = useState(subjects.length <= 8);
  const shown = open ? subjects : subjects.slice(0, 8);
  return (
    <div>
      <p className="mb-1 text-[13px] font-semibold">
        {repo} <span className="font-normal text-text-3">· {subjects.length}</span>
      </p>
      <ul className="flex flex-col gap-0.5">
        {shown.map((subject, index) => (
          <li
            key={`${subject}-${index}`}
            className="flex min-w-0 items-baseline gap-2 text-[13px] text-text-2">
            <GitCommitHorizontal
              className="size-3.5 shrink-0 translate-y-0.5 text-ok"
              aria-hidden
            />
            <span className="min-w-0">{subject}</span>
          </li>
        ))}
      </ul>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-1 text-[12.5px] text-ink hover:underline">
          {t('stats:more', { count: subjects.length - 8 })}
        </button>
      ) : null}
    </div>
  );
}

function BranchRow({ branch }: { branch: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <li className="flex items-center gap-2 font-mono text-[12.5px]">
      <GitBranch className="size-3.5 text-text-3" aria-hidden />
      <span className={branch.includes('-failed-') ? 'text-fail' : ''}>{branch}</span>
      <button
        type="button"
        aria-label={t('stats:copy', { branch })}
        onClick={() => {
          void navigator.clipboard.writeText(branch).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="inline-flex size-6 items-center justify-center rounded text-text-3 hover:bg-raised hover:text-text">
        {copied ? (
          <Check className="size-3.5 text-ok" aria-hidden />
        ) : (
          <Copy className="size-3.5" aria-hidden />
        )}
      </button>
    </li>
  );
}

function MemorySection({ id, title, text }: { id: string; title: string; text: string }) {
  if (!text) return null;
  return (
    <section aria-labelledby={`${id}-title`}>
      <SectionTitle>
        <span id={`${id}-title`}>{title}</span>
      </SectionTitle>
      <div className="max-h-80 overflow-y-auto text-[13px] leading-relaxed whitespace-pre-wrap text-text-2">
        {text}
      </div>
    </section>
  );
}

// Предложение поделиться удачным периодом: «Позже» прячет его до следующего открытия отчёта, «Не предлагать» —
// навсегда (настройки приложения, сбрасывается вместе с подсказками)
function ShareOffer({
  tasks,
  workMs,
  onShare,
}: {
  tasks: number;
  workMs: number;
  onShare: () => void;
}) {
  const { dismissed, dismiss, ready } = useHintDismissal();
  const [later, setLater] = useState(false);
  if (!ready || later || dismissed('offer.share')) return null;
  return (
    <aside className="relative flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-ink/25 bg-ink-soft/40 py-3 pr-11 pl-4">
      <Share2 className="size-4 shrink-0 text-ink" aria-hidden />
      <p className="min-w-0 flex-1 text-[13px] text-text">
        {t('stats:share.offer', { count: tasks, time: duration(workMs) })}
      </p>
      <div className="flex items-center gap-3 text-[12.5px]">
        <Button size="sm" variant="primary" icon={Share2} onClick={onShare}>
          {t('stats:share.open')}
        </Button>
        <button
          type="button"
          className="text-text-3 hover:text-text-2"
          onClick={() => dismiss(['offer.share'])}>
          {t('stats:share.never')}
        </button>
      </div>
      <IconButton
        icon={X}
        label={t('stats:share.later')}
        className="absolute top-1.5 right-1.5"
        onClick={() => setLater(true)}
      />
    </aside>
  );
}
