import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';

import type { ProjectAnalytics, WeekStats } from '@shared/api';

import { OutcomeMark } from '../components/marks';
import { CHART_WINDOWS, fittingWindow, StripChart } from '../components/strip-chart';
import { Banner, Readout, Readouts, SectionTitle } from '../components/ui';
import { call, errorText } from '../lib/api';
import { duration, usd } from '../lib/format';
import { t } from '../lib/i18n';
import { useIterations } from '../lib/queries';
import { useNow } from '../lib/use-now';

const PERIODS = [30, 90, 180] as const;

export function AnalyticsScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const [days, setDays] = useState<number>(90);
  const analytics = useQuery({
    queryKey: ['analytics', projectId, days],
    queryFn: () => call('analytics.project', { projectId, days }),
  });
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-8 px-8 py-6">
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-text-3">{t('stats:analytics.about')}</p>
        <div
          className="flex rounded-md border border-line bg-raised p-0.5"
          role="group"
          aria-label={t('stats:analytics.period')}>
          {PERIODS.map(value => (
            <button
              key={value}
              type="button"
              aria-pressed={days === value}
              onClick={() => setDays(value)}
              className="rounded px-3 py-1.5 text-[13px] text-text-2 aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
              {t('stats:analytics.days', { count: value })}
            </button>
          ))}
        </div>
      </div>
      <TimelineSection projectId={projectId} />
      {analytics.isError ? (
        <Banner tone="fail" title={t('stats:analytics.failed')}>
          {errorText(analytics.error)}
        </Banner>
      ) : null}
      {analytics.isPending ? (
        <div className="h-64 animate-pulse rounded-lg bg-raised" aria-busy />
      ) : null}
      {analytics.data ? <AnalyticsBody data={analytics.data} projectId={projectId} /> : null}
    </div>
  );
}

// Лента итераций с осью времени; щелчок по итерации открывает её во вкладке «Ход»
function TimelineSection({ projectId }: { projectId: string }) {
  const navigate = useNavigate();
  const [chosenHours, setHours] = useState<number | null>(null);
  const now = useNow(15_000);
  const iterations = useIterations(projectId);
  const list = iterations.data ?? [];
  if (list.length === 0) return null;
  const hours = chosenHours ?? fittingWindow(list, now);
  return (
    <section aria-labelledby="strip-title">
      <SectionTitle
        aside={
          <div
            className="flex rounded-md border border-line bg-raised p-0.5"
            role="group"
            aria-label={t('stats:analytics.window')}>
            {CHART_WINDOWS.map(option => (
              <button
                key={option.hours}
                type="button"
                aria-pressed={hours === option.hours}
                onClick={() => setHours(option.hours)}
                className="rounded px-2.5 py-1 text-[12.5px] text-text-2 transition-colors hover:text-text aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
                {t(option.key)}
              </button>
            ))}
          </div>
        }>
        <span id="strip-title">{t('stats:analytics.strip')}</span>
      </SectionTitle>
      <div className="chart-paper overflow-hidden rounded-lg border border-line shadow-card">
        <StripChart
          iterations={list}
          hours={hours}
          now={now}
          selectedId={null}
          onSelect={id =>
            void navigate({
              to: '/projects/$projectId',
              params: { projectId },
              search: { iteration: id },
            })
          }
        />
      </div>
    </section>
  );
}

function AnalyticsBody({ data, projectId }: { data: ProjectAnalytics; projectId: string }) {
  const [table, setTable] = useState(false);
  if (data.weeks.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-[14px] text-text-2">
        {t('stats:analytics.empty')}
      </p>
    );
  }
  return (
    <>
      <Readouts>
        <Readout
          label={t('stats:analytics.rollbackRate')}
          value={`${Math.round(data.rollbackRate * 100)}%`}
          warn={data.rollbackRate > 0.3}
        />
        <Readout
          label={t('stats:analytics.taskCost')}
          value={data.costPerDoneTask === null ? '—' : usd(data.costPerDoneTask)}
        />
        <Readout
          label={t('stats:analytics.typical')}
          value={data.medianIterationMs === null ? '—' : duration(data.medianIterationMs)}
        />
        <Readout label={t('stats:analytics.unreviewed')} value={String(data.unreviewed)} />
      </Readouts>

      <section aria-labelledby="weeks-title">
        <SectionTitle
          aside={
            <button
              type="button"
              onClick={() => setTable(value => !value)}
              className="text-[12.5px] text-text-2 hover:text-text">
              {table ? t('stats:analytics.showChart') : t('stats:analytics.showTable')}
            </button>
          }>
          <span id="weeks-title">{t('stats:analytics.weeks')}</span>
        </SectionTitle>
        <div
          className="mb-3 flex flex-wrap gap-4 text-[12.5px] text-text-2"
          aria-label={t('stats:analytics.legend')}>
          <span className="flex items-center gap-1.5">
            <OutcomeMark outcome="committed" size={10} />
            {t('stats:analytics.done')}
          </span>
          <span className="flex items-center gap-1.5">
            <OutcomeMark outcome="rolled-back" size={10} />
            {t('stats:analytics.rollback')}
          </span>
          <span className="flex items-center gap-1.5">
            <OutcomeMark outcome="interrupted" size={10} />
            {t('stats:analytics.other')}
          </span>
        </div>
        {table ? (
          <WeeksTable weeks={data.weeks} />
        ) : (
          <WeeksChart weeks={fillWeeks(data.weeks, data.days)} />
        )}
      </section>

      {data.weeks.some(week => week.costUsd > 0) ? (
        <section aria-labelledby="cost-title">
          <SectionTitle>
            <span id="cost-title">{t('stats:analytics.cost')}</span>
          </SectionTitle>
          <CostChart weeks={fillWeeks(data.weeks, data.days)} />
        </section>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
        <section aria-labelledby="checks-title">
          <SectionTitle>
            <span id="checks-title">{t('stats:analytics.checks')}</span>
          </SectionTitle>
          {data.failingChecks.length === 0 ? (
            <p className="text-[13px] text-text-3">{t('stats:analytics.noRollbacks')}</p>
          ) : (
            <BarList
              items={data.failingChecks.map(item => ({ label: item.check, value: item.count }))}
              tone="var(--fail)"
            />
          )}
        </section>
        <section aria-labelledby="repos-title">
          <SectionTitle>
            <span id="repos-title">{t('stats:analytics.repos')}</span>
          </SectionTitle>
          {data.repos.length === 0 ? (
            <p className="text-[13px] text-text-3">{t('stats:analytics.noCommits')}</p>
          ) : (
            <BarList
              items={data.repos.map(item => ({ label: item.repo, value: item.commits }))}
              tone="var(--ink)"
            />
          )}
        </section>
      </div>

      {data.expensive.length > 0 ? (
        <section aria-labelledby="expensive-title">
          <SectionTitle>
            <span id="expensive-title">{t('stats:analytics.expensive')}</span>
          </SectionTitle>
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-raised">
            {data.expensive.map(item => (
              <li key={item.number} className="flex items-baseline gap-3 px-4 py-2.5 text-[13px]">
                <span className="w-20 shrink-0 font-mono font-semibold tabular">
                  {usd(item.costUsd)}
                </span>
                <span className="font-mono text-text-3 tabular">
                  {t('ui:number', { number: item.number })}
                </span>
                <span className="min-w-0 truncate">{item.task ?? t('stats:noTask')}</span>
                <Link
                  to="/projects/$projectId"
                  params={{ projectId }}
                  className="ml-auto shrink-0 text-ink hover:underline">
                  {t('stats:analytics.toIterations')}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

const CHART_HEIGHT = 180;

// Ось дат — все недели периода, а не только недели с итерациями: одна неделя стоит на своём месте
function fillWeeks(weeks: WeekStats[], days: number): WeekStats[] {
  const byWeek = new Map(weeks.map(week => [week.week, week]));
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const count = Math.ceil(days / 7);
  const result: WeekStats[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const date = new Date(start);
    date.setDate(date.getDate() - index * 7);
    const pad = (value: number): string => String(value).padStart(2, '0');
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    result.push(
      byWeek.get(key) ?? { week: key, iterations: 0, committed: 0, rolledBack: 0, costUsd: 0 },
    );
  }
  return result;
}

// Подпись недели только у каждой n-й, чтобы подписи не слипались на длинном периоде
function labelEvery(count: number): number {
  return count <= 13 ? 1 : count <= 26 ? 2 : 4;
}

function weekLabel(week: string): string {
  const [, month, day] = week.split('-');
  return `${day}.${month}`;
}

// Столбцы недель на бумаге ленты: снизу готово, над ним откат, сверху прочее со штриховкой — как «оборвано» на ленте.
// Между частями столбца 2px фона, у вершины скругление 4px; легенда с формами отметок и таблица дублируют цвет
function WeeksChart({ weeks }: { weeks: WeekStats[] }) {
  const [hover, setHover] = useState<WeekStats | null>(null);
  const max = Math.max(...weeks.map(week => week.iterations), 1);
  const scale = (value: number): number => (value / max) * (CHART_HEIGHT - 8);
  return (
    <div className="chart-paper relative rounded-lg border border-line px-4 pt-4 pb-2">
      <div
        className="flex h-[200px] items-end gap-1.5 border-b border-line-strong pb-0"
        role="img"
        aria-label={t('stats:analytics.weeks')}>
        <svg width="0" height="0" aria-hidden className="absolute">
          <defs>
            <pattern
              id="other-hatch"
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)">
              <rect width="6" height="6" fill="var(--idle)" opacity="0.35" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--idle)" strokeWidth="2" />
            </pattern>
          </defs>
        </svg>
        {weeks.map(week => {
          const other = week.iterations - week.committed - week.rolledBack;
          return (
            <div
              key={week.week}
              className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
              onMouseEnter={() => setHover(week)}
              onMouseLeave={() =>
                setHover(current => (current?.week === week.week ? null : current))
              }>
              <svg
                width="100%"
                height={CHART_HEIGHT}
                viewBox={`0 0 24 ${CHART_HEIGHT}`}
                preserveAspectRatio="none"
                className="max-w-[44px]">
                <Stack values={[week.committed, week.rolledBack, other]} scale={scale} />
              </svg>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {weeks.map((week, index) => (
          <span
            key={week.week}
            className="min-w-0 flex-1 truncate text-center font-mono text-[10.5px] text-text-3">
            {index % labelEvery(weeks.length) === 0 ? weekLabel(week.week) : ''}
          </span>
        ))}
      </div>
      {hover ? (
        <div className="pointer-events-none absolute top-2 right-2 rounded-md border border-line bg-raised px-3 py-2 text-[12.5px] shadow-pop">
          <p className="font-semibold">
            {t('stats:analytics.weekOf', { week: weekLabel(hover.week) })}
          </p>
          <p className="text-text-2">
            {t('stats:analytics.weekSummary', {
              count: hover.iterations,
              committed: hover.committed,
              rolledBack: hover.rolledBack,
            })}
          </p>
          {hover.costUsd > 0 ? <p className="font-mono text-text-3">{usd(hover.costUsd)}</p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Stack({
  values,
  scale,
}: {
  values: [number, number, number];
  scale: (value: number) => number;
}) {
  const fills = ['var(--ok)', 'var(--fail)', 'url(#other-hatch)'];
  let y = CHART_HEIGHT;
  const parts = values.map((value, index) => {
    const height = scale(value);
    if (height <= 0) return null;
    y -= height;
    const top = y;
    y -= 2;
    return { top, height: Math.max(height, 2), fill: fills[index] ?? 'var(--idle)' };
  });
  const visible = parts.flatMap(part => (part ? [part] : []));
  const last = visible.at(-1);
  return (
    <>
      {visible.map(part => (
        <rect
          key={part.top}
          x="0"
          y={part.top}
          width="24"
          height={part.height}
          rx={part === last ? 4 : 0}
          fill={part.fill}
        />
      ))}
    </>
  );
}

function WeeksTable({ weeks }: { weeks: WeekStats[] }) {
  return (
    <table className="w-full text-[13px]">
      <thead>
        <tr className="border-b border-line text-left text-text-3">
          <th className="py-2 font-medium">{t('stats:analytics.weekStart')}</th>
          <th className="py-2 text-right font-medium">{t('stats:analytics.colIterations')}</th>
          <th className="py-2 text-right font-medium">{t('stats:analytics.colDone')}</th>
          <th className="py-2 text-right font-medium">{t('stats:analytics.colRollbacks')}</th>
          <th className="py-2 text-right font-medium">{t('stats:analytics.colCost')}</th>
        </tr>
      </thead>
      <tbody className="font-mono tabular">
        {weeks.map(week => (
          <tr key={week.week} className="border-b border-line">
            <td className="py-1.5">{weekLabel(week.week)}</td>
            <td className="py-1.5 text-right">{week.iterations}</td>
            <td className="py-1.5 text-right">{week.committed}</td>
            <td className="py-1.5 text-right">{week.rolledBack}</td>
            <td className="py-1.5 text-right">{week.costUsd > 0 ? usd(week.costUsd) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Расход по неделям: одна серия чернилами на бумаге, шкала — линия максимума с подписью, точное значение в подсказке
function CostChart({ weeks }: { weeks: WeekStats[] }) {
  const max = Math.max(...weeks.map(week => week.costUsd), 0.01);
  return (
    <div className="chart-paper relative rounded-lg border border-line px-4 pt-6 pb-2">
      <span className="absolute top-1.5 left-4 font-mono text-[10.5px] text-text-3">
        {usd(max)}
      </span>
      <div
        className="relative flex h-[120px] items-end gap-1.5 border-t border-dashed border-t-line-strong border-b border-b-line-strong"
        role="img"
        aria-label={t('stats:analytics.cost')}>
        {weeks.map(week => (
          <div
            key={week.week}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
            title={t('stats:analytics.weekCost', {
              week: weekLabel(week.week),
              cost: usd(week.costUsd),
            })}>
            <div
              className="w-full max-w-[44px] rounded-t bg-ink"
              style={{
                height: `${(week.costUsd / max) * 100}%`,
                minHeight: week.costUsd > 0 ? 2 : 0,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {weeks.map((week, index) => (
          <span
            key={week.week}
            className="min-w-0 flex-1 truncate text-center font-mono text-[10.5px] text-text-3">
            {index % labelEvery(weeks.length) === 0 ? weekLabel(week.week) : ''}
          </span>
        ))}
      </div>
    </div>
  );
}

// Горизонтальные полосы одного ряда с подписью значения у конца — без легенды, заголовок называет ряд
function BarList({ items, tone }: { items: { label: string; value: number }[]; tone: string }) {
  const max = Math.max(...items.map(item => item.value), 1);
  return (
    <ul className="flex flex-col gap-2">
      {items.map(item => (
        <li
          key={item.label}
          className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] items-center gap-3 text-[13px]">
          <span className="truncate text-text-2" title={item.label}>
            {item.label}
          </span>
          <span
            className="h-2.5 rounded-r"
            style={{ width: `${(item.value / max) * 100}%`, background: tone }}
          />
          <span className="font-mono text-text tabular">{item.value}</span>
        </li>
      ))}
    </ul>
  );
}
