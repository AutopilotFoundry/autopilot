import * as Dialog from '@radix-ui/react-dialog';
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { AUTOPILOT_REPOSITORY, SHARE_TARGETS } from '@shared/brand';
import type { ShareTarget } from '@shared/brand';
import { LOCALE_NAMES, LOCALES, NAMESPACES } from '@shared/i18n';
import type { Locale } from '@shared/i18n';
import type { ProjectReport, ReportRange } from '@shared/report';

import { call, errorText } from '../lib/api';
import { currentLocale, i18nInstance, t } from '../lib/i18n';
import { useBacklogHistory, useStats } from '../lib/queries';
import {
  badgeMarkdown,
  canvasPng,
  drawShareCard,
  greenRate,
  loadCardFonts,
  reportNumbers,
} from '../lib/share-card';

import { Button, IconButton, Switch } from './ui';

// «Поделиться»: карточка-картинка за период отчёта и бейдж README за весь проект. Обе ведут на Autopilot
export function ShareDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  range,
  report,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  projectName: string;
  range: ReportRange;
  report: ProjectReport;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-[fade_150ms_ease-out]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-48px)] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-xl border border-line bg-raised p-5 shadow-pop focus:outline-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-[16px] font-semibold">
                {t('stats:share.title')}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-[13px] text-text-2">
                {t('stats:share.about')}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton icon={X} label={t('stats:share.close')} />
            </Dialog.Close>
          </div>
          {open ? (
            <>
              <CardSection projectName={projectName} range={range} report={report} />
              <BadgeSection projectId={projectId} />
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function CardSection({
  projectName,
  range,
  report,
}: {
  projectName: string;
  range: ReportRange;
  report: ProjectReport;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [showCost, setShowCost] = useState(false);
  const [locale, setLocale] = useState<Locale>(currentLocale());
  const [done, setDone] = useState<'copied' | 'saved' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const target = canvas.current;
    if (!target) return;
    // Начертания шрифта окна грузятся по требованию: карточка рисуется, когда они готовы
    void loadCardFonts().then(() =>
      drawShareCard(target, {
        project: projectName,
        range,
        numbers: reportNumbers(report),
        showCost,
        locale,
      }),
    );
  }, [projectName, range, report, showCost, locale]);

  const flash = (kind: 'copied' | 'saved'): void => {
    setDone(kind);
    window.setTimeout(() => setDone(null), 1500);
  };
  const copy = async (): Promise<void> => {
    if (!canvas.current) return;
    const blob = await canvasPng(canvas.current);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    flash('copied');
  };
  const save = async (): Promise<void> => {
    if (!canvas.current) return;
    const data = canvas.current.toDataURL('image/png').split(',')[1] ?? '';
    const path = await call('app.saveImage', { name: 'autopilot.png', png: data });
    if (path) flash('saved');
  };
  const run = (action: () => Promise<void>): void => {
    setError(null);
    action().catch((failure: unknown) => setError(errorText(failure)));
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby="share-card-title">
      <h3 id="share-card-title" className="text-[14px] font-semibold">
        {t('stats:share.card')}
      </h3>
      <canvas
        ref={canvas}
        className="aspect-[1200/630] w-full rounded-lg border border-line"
        aria-label={t('stats:share.card')}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div
            className="flex rounded-md border border-line bg-raised p-0.5"
            role="group"
            aria-label={t('stats:share.language')}>
            {LOCALES.map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={locale === option}
                title={LOCALE_NAMES[option]}
                onClick={() => setLocale(option)}
                className="rounded px-2.5 py-1 font-mono text-[12px] text-text-2 uppercase transition-colors hover:text-text aria-pressed:bg-sunken aria-pressed:font-medium aria-pressed:text-text">
                {option}
              </button>
            ))}
          </div>
          <Switch
            id="share-cost"
            checked={showCost}
            onChange={setShowCost}
            label={t('stats:share.showCost')}
          />
        </div>
        <div className="flex gap-2">
          <Button icon={done === 'saved' ? Check : Download} onClick={() => run(save)}>
            {done === 'saved' ? t('stats:share.saved') : t('stats:share.save')}
          </Button>
          <Button
            variant="primary"
            icon={done === 'copied' ? Check : Copy}
            onClick={() => run(copy)}>
            {done === 'copied' ? t('stats:share.copied') : t('stats:share.copy')}
          </Button>
        </div>
      </div>
      {error ? <p className="text-[12.5px] text-fail">{error}</p> : null}
      <PostSection locale={locale} tasks={report.doneTasks.length} />
    </section>
  );
}

const TARGET_NAMES: Record<ShareTarget, string> = {
  x: 'X',
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
};

// Текст поста на языке карточки: ссылка на картинке не кликается, кликается ссылка в тексте рядом с ней
function PostSection({ locale, tasks }: { locale: Locale; tasks: number }) {
  const [copied, setCopied] = useState(false);
  const text = i18nInstance().getFixedT(locale, NAMESPACES)('stats:share.post', { count: tasks });
  const full = `${text}\n${AUTOPILOT_REPOSITORY}`;
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <div>
        <h4 className="text-[13px] font-semibold">{t('stats:share.postTitle')}</h4>
        <p className="mt-0.5 text-[12.5px] text-text-2">{t('stats:share.postAbout')}</p>
      </div>
      <p className="rounded-md border border-line bg-sunken px-3 py-2 text-[13px] whitespace-pre-line text-text">
        {full}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          icon={copied ? Check : Copy}
          onClick={() => {
            void navigator.clipboard.writeText(full).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}>
          {copied ? t('stats:share.copied') : t('stats:share.copyPost')}
        </Button>
        {SHARE_TARGETS.map(target => (
          <Button
            key={target}
            variant="ghost"
            icon={ExternalLink}
            onClick={() => void call('app.share', { target, text })}>
            {TARGET_NAMES[target]}
          </Button>
        ))}
      </div>
    </div>
  );
}

function BadgeSection({ projectId }: { projectId: string }) {
  const stats = useStats(projectId, null);
  const done = useBacklogHistory(projectId, 'done', 0, 1);
  const [copied, setCopied] = useState(false);
  if (!stats.data || !done.data) return null;
  const rate = greenRate(stats.data.committed, stats.data.rolledBack) ?? 100;
  const value = t('stats:share.badgeValue', { count: done.data.total, rate });
  const markdown = badgeMarkdown(value);
  return (
    <section className="flex flex-col gap-3" aria-labelledby="share-badge-title">
      <div>
        <h3 id="share-badge-title" className="text-[14px] font-semibold">
          {t('stats:share.badge')}
        </h3>
        <p className="mt-0.5 text-[12.5px] text-text-2">{t('stats:share.badgeAbout')}</p>
      </div>
      {/* Превью рисуется на месте: окну запрещено грузить картинки извне, сам бейдж отдаёт shields.io */}
      <span className="inline-flex self-start overflow-hidden rounded text-[11px] leading-5 font-medium text-white">
        <span className="bg-[#555] px-1.5">Autopilot</span>
        <span className="bg-[#2f6fed] px-1.5">{value}</span>
      </span>
      <div className="flex items-start gap-2">
        <code className="min-w-0 flex-1 rounded-md border border-line bg-sunken px-2.5 py-2 font-mono text-[11.5px] break-all text-text-2">
          {markdown}
        </code>
        <Button
          icon={copied ? Check : Copy}
          onClick={() => {
            void navigator.clipboard.writeText(markdown).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}>
          {copied ? t('stats:share.copied') : t('stats:share.copyMarkdown')}
        </Button>
      </div>
    </section>
  );
}
