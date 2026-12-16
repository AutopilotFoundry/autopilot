import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquareWarning, RotateCcw, Undo2, X } from 'lucide-react';
import { useState } from 'react';
import { Trans } from 'react-i18next';

import type { IterationRecord, ReviewDecision } from '@shared/loop';

import { call, errorText } from '../lib/api';
import { dateTime } from '../lib/format';
import { t } from '../lib/i18n';
import { keys, upsertIterationPages } from '../lib/queries';

import { ConfirmDialog } from './confirm';
import { Button, Textarea } from './ui';

const REVIEW_TONE: Record<ReviewDecision, string> = {
  accepted: 'bg-ok-soft text-ok',
  changes: 'bg-warn-soft text-warn',
  reverted: 'bg-fail-soft text-fail',
};

type Action = 'accepted' | 'changes' | 'reverted' | 'resume-failed';

// Ревью итерации. Цикл его не ждёт: решение становится отметкой или задачей агенту первой в бэклоге
export function IterationReviewBar({ record }: { record: IterationRecord }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<'changes' | 'resume-failed' | null>(null);
  const [comment, setComment] = useState('');
  const [confirmRevert, setConfirmRevert] = useState(false);
  // Решённая итерация показывает решение; кнопки снова появляются, только если решение пересматривают
  const [reopened, setReopened] = useState(false);
  const [help, setHelp] = useState(false);
  const review = useMutation({
    mutationFn: (action: Action) =>
      call('iterations.review', {
        iterationId: record.id,
        decision: action,
        comment: comment.trim() || null,
      }),
    onSuccess: result => {
      client.setQueryData<IterationRecord[]>(keys.iterations(record.projectId), list =>
        list?.map(item => (item.id === record.id ? result.record : item)),
      );
      upsertIterationPages(client, result.record);
      void client.invalidateQueries({ queryKey: keys.backlog(record.projectId) });
      setMode(null);
      setComment('');
      setConfirmRevert(false);
      setReopened(false);
    },
  });
  if (record.outcome === 'running') return null;
  const hasCommits = record.commits.some(commit => commit.sha);
  const canResume = record.outcome === 'rolled-back' && record.failedBranch !== null;
  if (!hasCommits && !canResume) return null;

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-raised px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[12.5px] font-medium text-text-3">{t('iteration:review')}</span>
        {record.review ? (
          <span
            className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${REVIEW_TONE[record.review.decision]}`}
            title={record.review.comment ?? undefined}>
            {t(`iteration:decision.${record.review.decision}`)} · {dateTime(record.review.at)}
          </span>
        ) : (
          <span className="text-[12.5px] text-text-3">{t('iteration:optional')}</span>
        )}
        <button
          type="button"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
          className="text-[12.5px] text-ink hover:underline">
          {help ? t('iteration:hideHelp') : t('iteration:showHelp')}
        </button>
        <span className="ml-auto flex gap-1.5">
          {record.review && !reopened ? (
            <Button size="sm" variant="ghost" onClick={() => setReopened(true)}>
              {t('iteration:change')}
            </Button>
          ) : null}
          {(!record.review || reopened) && hasCommits ? (
            <>
              <Button
                size="sm"
                icon={Check}
                busy={review.isPending && review.variables === 'accepted'}
                title={t('iteration:acceptTitle')}
                onClick={() => review.mutate('accepted')}>
                {t('iteration:accept')}
              </Button>
              <Button
                size="sm"
                icon={MessageSquareWarning}
                title={t('iteration:reworkTitle')}
                onClick={() => setMode('changes')}>
                {t('iteration:rework')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={Undo2}
                className="text-fail"
                title={t('iteration:revertTitle')}
                onClick={() => setConfirmRevert(true)}>
                {t('iteration:revert')}
              </Button>
            </>
          ) : null}
          {(!record.review || reopened) && canResume ? (
            <Button size="sm" icon={RotateCcw} onClick={() => setMode('resume-failed')}>
              {t('iteration:resume')}
            </Button>
          ) : null}
        </span>
      </div>
      {help ? (
        <ul className="flex flex-col gap-1 text-[12.5px] leading-relaxed text-text-2">
          <li>
            <Trans
              t={t}
              i18nKey="iteration:helpAccept"
              components={{ b: <span className="font-medium text-text" /> }}
            />
          </li>
          <li>
            <Trans
              t={t}
              i18nKey="iteration:helpRework"
              components={{ b: <span className="font-medium text-text" /> }}
            />
          </li>
          <li>
            <Trans
              t={t}
              i18nKey="iteration:helpRevert"
              components={{ b: <span className="font-medium text-text" /> }}
            />
          </li>
          {canResume ? (
            <li>
              <Trans
                t={t}
                i18nKey="iteration:helpResume"
                components={{ b: <span className="font-medium text-text" /> }}
              />
            </li>
          ) : null}
          <li>{t('iteration:helpNothing')}</li>
        </ul>
      ) : null}
      {mode ? (
        <div className="flex flex-col gap-2">
          <Textarea
            autoFocus
            rows={2}
            value={comment}
            onChange={event => setComment(event.target.value)}
            placeholder={
              mode === 'changes' ? t('iteration:reworkPlaceholder') : t('iteration:notePlaceholder')
            }
            aria-label={t('iteration:comment')}
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              {t('iteration:cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={mode === 'changes' && !comment.trim()}
              busy={review.isPending}
              onClick={() => review.mutate(mode)}>
              {t('iteration:queue')}
            </Button>
          </div>
        </div>
      ) : null}
      {review.isSuccess ? <p className="text-[12.5px] text-ok">{review.data.note}</p> : null}
      {review.error ? <p className="text-[12.5px] text-fail">{errorText(review.error)}</p> : null}
      <ConfirmDialog
        open={confirmRevert}
        onOpenChange={setConfirmRevert}
        title={t('iteration:confirmTitle', { number: record.number })}
        confirmLabel={t('iteration:confirm')}
        busy={review.isPending}
        onConfirm={() => review.mutate('reverted')}>
        {t('iteration:confirmAbout')}
      </ConfirmDialog>
    </div>
  );
}

// Полный текст коммита: строки добавлений и удалений подсвечены
export function CommitPatchDialog({
  iterationId,
  sha,
  onClose,
}: {
  iterationId: string;
  sha: string | null;
  onClose: () => void;
}) {
  const patch = useQuery({
    queryKey: ['patch', iterationId, sha],
    queryFn: () => call('iterations.patch', { iterationId, sha: sha ?? '' }),
    enabled: sha !== null,
    staleTime: Infinity,
  });
  return (
    <Dialog.Root open={sha !== null} onOpenChange={open => (open ? undefined : onClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content className="fixed top-[6vh] left-1/2 z-50 flex max-h-[88vh] w-[min(1100px,calc(100vw-48px))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <Dialog.Title className="font-mono text-[13px]">{sha?.slice(0, 12)}</Dialog.Title>
            <Dialog.Close
              className="inline-flex size-7 items-center justify-center rounded-md text-text-2 hover:bg-surface"
              aria-label={t('iteration:close')}>
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            {t('iteration:commitChanges')}
          </Dialog.Description>
          <div className="min-h-0 flex-1 overflow-auto bg-sunken px-4 py-3 font-mono text-[12px] leading-[1.55]">
            {patch.isPending ? <p className="text-text-3">{t('iteration:readingCommit')}</p> : null}
            {patch.error ? <p className="text-fail">{errorText(patch.error)}</p> : null}
            {patch.data?.patch.split('\n').map((line, index) => (
              <div
                key={index}
                className={`whitespace-pre ${
                  line.startsWith('+') && !line.startsWith('+++')
                    ? 'bg-ok-soft text-ok'
                    : line.startsWith('-') && !line.startsWith('---')
                      ? 'bg-fail-soft text-fail'
                      : line.startsWith('@@')
                        ? 'text-ink'
                        : line.startsWith('diff ')
                          ? 'mt-3 font-semibold text-text'
                          : 'text-text-2'
                }`}>
                {line || ' '}
              </div>
            ))}
            {patch.data?.truncated ? (
              <p className="mt-3 text-warn">{t('iteration:commitTruncated')}</p>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
