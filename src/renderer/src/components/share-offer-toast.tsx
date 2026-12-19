import { useQuery } from '@tanstack/react-query';
import { useMatchRoute } from '@tanstack/react-router';
import { Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { ReportRange } from '@shared/report';

import { call } from '../lib/api';
import { duration } from '../lib/format';
import { t } from '../lib/i18n';
import { keys, useProject } from '../lib/queries';
import { reportNumbers } from '../lib/share-card';

import { useHintDismissal } from './hint';
import { ShareDialog } from './share-dialog';
import { Button, IconButton } from './ui';

// Всплывающее предложение поделиться результатом на любом экране проекта, кроме отчёта (там своя плашка). Цифры за
// неделю; появляется не сразу после открытия проекта и не чаще раза в несколько дней. «Не предлагать» закрывает его
// вместе с плашкой отчёта навсегда
const RANGE: ReportRange = '7d';
const MIN_TASKS = 3;
const SHOW_DELAY_MS = 20_000;
const REPEAT_AFTER_MS = 3 * 24 * 60 * 60 * 1000;
const SHOWN_KEY = 'offer.share.shownAt';

export function ShareOfferToast({ projectId }: { projectId: string }) {
  const matchRoute = useMatchRoute();
  const onReport = Boolean(matchRoute({ to: '/projects/$projectId/report', fuzzy: true }));
  const { dismissed, dismiss, ready } = useHintDismissal();
  const project = useProject(projectId);
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const eligible = ready && !dismissed('offer.share') && !onReport && !closed;
  const report = useQuery({
    queryKey: keys.report(projectId, RANGE),
    queryFn: () => call('reports.build', { projectId, range: RANGE }),
    enabled: eligible && due,
  });

  useEffect(() => {
    if (!eligible || Date.now() - readShownAt() < REPEAT_AFTER_MS) return;
    const timer = setTimeout(() => setDue(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [eligible]);

  const tasks = report.data ? reportNumbers(report.data).tasks : 0;
  const visible = eligible && due && tasks >= MIN_TASKS;

  // Показ засчитывается сразу: «Позже» или просто не замеченная всплывашка вернутся только через несколько дней
  useEffect(() => {
    if (visible) writeShownAt(Date.now());
  }, [visible]);

  return (
    <>
      {visible && report.data ? (
        <aside
          role="status"
          className="fixed right-6 bottom-14 z-40 flex w-[380px] max-w-[calc(100vw-48px)] flex-col gap-3 rounded-lg border border-ink/40 bg-raised py-3 pr-11 pl-4 shadow-lg">
          <div className="flex gap-3">
            <Share2 className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />
            <p className="min-w-0 text-[13px] text-text">
              {t('stats:share.offer', { count: tasks, time: duration(report.data.workMs) })}
            </p>
          </div>
          <div className="flex items-center gap-3 pl-7 text-[12.5px]">
            <Button
              size="sm"
              variant="primary"
              icon={Share2}
              onClick={() => {
                setSharing(true);
                setClosed(true);
              }}>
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
            onClick={() => setClosed(true)}
          />
        </aside>
      ) : null}
      {report.data && project.data ? (
        <ShareDialog
          open={sharing}
          onOpenChange={setSharing}
          projectId={projectId}
          projectName={project.data.name}
          range={RANGE}
          report={report.data}
        />
      ) : null}
    </>
  );
}

// Время последнего показа помнится в этом окне; без хранилища всплывашка просто может прийти раньше
function readShownAt(): number {
  try {
    return Number(localStorage.getItem(SHOWN_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function writeShownAt(at: number): void {
  try {
    localStorage.setItem(SHOWN_KEY, String(at));
  } catch {
    // Хранилище недоступно: пауза между показами действует до перезапуска окна
  }
}
