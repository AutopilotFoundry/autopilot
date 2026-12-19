import { useParams } from '@tanstack/react-router';
import { ExternalLink, Play } from 'lucide-react';

import type { MediaAssetView } from '@shared/media';
import type { PublicationAction, PublicationView } from '@shared/publish';

import { Banner, Button, Readout, Readouts, SectionTitle } from '../components/ui';
import { call, errorText } from '../lib/api';
import { dateTime, usd } from '../lib/format';
import { t } from '../lib/i18n';
import { keys, useAction, useMediaAssets, usePublications } from '../lib/queries';

// Действия человека по состоянию публикации
const ACTIONS: Record<PublicationView['status'], PublicationAction[]> = {
  draft: [],
  review: ['approve', 'now', 'reject'],
  scheduled: ['now', 'reject'],
  uploading: [],
  published: [],
  failed: ['retry', 'reject'],
  rejected: [],
};

const STATUS_TONE: Record<PublicationView['status'], string> = {
  draft: 'text-text-3',
  review: 'text-warn',
  scheduled: 'text-text-2',
  uploading: 'text-text-2',
  published: 'text-ok',
  failed: 'text-fail',
  rejected: 'text-text-3',
};

// Вкладка видео-проекта: что выпущено и куда, что ждёт одобрения, сколько стоила генерация
export function VideoScreen() {
  const { projectId } = useParams({ from: '/_app/projects/$projectId' });
  const publications = usePublications(projectId);
  const assets = useMediaAssets(projectId);
  const error = publications.error ?? assets.error;
  return (
    <div className="mx-auto flex max-w-[1240px] flex-col gap-8 px-8 py-6">
      <p className="text-[13px] text-text-3">{t('content:screen.about')}</p>
      {error ? (
        <Banner tone="fail" title={t('content:screen.failed')}>
          {errorText(error)}
        </Banner>
      ) : null}
      <Totals publications={publications.data ?? []} assets={assets.data ?? []} />
      <section>
        <SectionTitle>{t('content:screen.publications')}</SectionTitle>
        <Publications projectId={projectId} rows={publications.data ?? []} />
      </section>
      <section>
        <SectionTitle>{t('content:screen.assets')}</SectionTitle>
        <Assets rows={assets.data ?? []} />
      </section>
    </div>
  );
}

function Totals({
  publications,
  assets,
}: {
  publications: PublicationView[];
  assets: MediaAssetView[];
}) {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const today = assets
    .filter(asset => new Date(asset.createdAt) >= dayStart)
    .reduce((sum, asset) => sum + asset.costUsd, 0);
  const total = assets.reduce((sum, asset) => sum + asset.costUsd, 0);
  const published = publications.filter(row => row.status === 'published');
  const monthAgo = Date.now() - 30 * 86_400_000;
  const views = published
    .filter(row => row.publishedAt && new Date(row.publishedAt).getTime() >= monthAgo)
    .reduce((sum, row) => sum + (row.views ?? 0), 0);
  return (
    <Readouts>
      <Readout label={t('content:screen.spentToday')} value={usd(today)} />
      <Readout label={t('content:screen.spentTotal')} value={usd(total)} />
      <Readout label={t('content:screen.published')} value={String(published.length)} />
      <Readout label={t('content:screen.views')} value={views.toLocaleString()} />
    </Readouts>
  );
}

function Publications({ projectId, rows }: { projectId: string; rows: PublicationView[] }) {
  const act = useAction('publish.action', input => [keys.publications(input.projectId)]);
  if (rows.length === 0)
    return <p className="text-[13px] text-text-3">{t('content:screen.noPublications')}</p>;
  // Ждущие решения человека — первыми
  const ordered = [...rows].sort(
    (a, b) => Number(b.status === 'review') - Number(a.status === 'review'),
  );
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-raised">
      {ordered.map(row => (
        <li
          key={row.id}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-[13px]">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{row.title}</p>
            <p className="truncate text-[12px] text-text-3">
              {[row.episode, row.series, `${row.channel} · ${row.platform}`]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {row.error ? <p className="mt-1 text-[12px] text-fail">{row.error}</p> : null}
            {row.views !== null ? (
              <p className="mt-1 text-[12px] text-text-2">
                {t('content:screen.stats', {
                  views: row.views,
                  likes: row.likes ?? 0,
                  comments: row.comments ?? 0,
                })}
              </p>
            ) : null}
          </div>
          <span className={`text-[12.5px] ${STATUS_TONE[row.status]}`}>
            {t(`content:screen.status.${row.status}`)}
            {row.status === 'scheduled'
              ? ` ${t('content:screen.at', { time: dateTime(row.scheduledAt) })}`
              : ''}
          </span>
          <div className="flex gap-1.5">
            {row.videoFile ? (
              <Button
                icon={Play}
                onClick={() => {
                  if (row.videoFile) void call('app.openPath', { path: row.videoFile });
                }}>
                {t('content:screen.open')}
              </Button>
            ) : null}
            {row.url ? (
              <Button
                icon={ExternalLink}
                onClick={() => void call('publish.open', { projectId, id: row.id })}>
                {t('content:screen.link')}
              </Button>
            ) : null}
            {ACTIONS[row.status].map(action => (
              <Button
                key={action}
                variant={action === 'approve' ? 'primary' : 'ghost'}
                busy={
                  act.isPending && act.variables.id === row.id && act.variables.action === action
                }
                onClick={() => act.mutate({ projectId, id: row.id, action })}>
                {t(`content:screen.action.${action}`)}
              </Button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Assets({ rows }: { rows: MediaAssetView[] }) {
  if (rows.length === 0)
    return <p className="text-[13px] text-text-3">{t('content:screen.noAssets')}</p>;
  return (
    <ul className="divide-y divide-line rounded-lg border border-line bg-raised">
      {rows.map(row => (
        <li
          key={row.id}
          className="grid grid-cols-[110px_70px_minmax(0,1fr)_80px_130px] gap-3 px-4 py-2 text-[12.5px]">
          <span className="truncate font-mono">{row.episode}</span>
          <span className="text-text-2">{row.kind}</span>
          <span className={`truncate ${row.status === 'failed' ? 'text-fail' : ''}`}>
            {row.status === 'failed' ? row.error : (row.path ?? '')}
            <span className="ml-2 text-text-3">{row.prompt}</span>
          </span>
          <span className="text-right font-mono tabular">{usd(row.costUsd)}</span>
          <span className="text-right text-text-3">{dateTime(row.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}
