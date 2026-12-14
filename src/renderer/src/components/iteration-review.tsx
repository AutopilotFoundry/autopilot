import * as Dialog from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, MessageSquareWarning, RotateCcw, Undo2, X } from 'lucide-react';
import { useState } from 'react';

import type { IterationRecord, ReviewDecision } from '@shared/loop';

import { call, errorText } from '../lib/api';
import { dateTime } from '../lib/format';
import { keys, upsertIterationPages } from '../lib/queries';

import { ConfirmDialog } from './confirm';
import { Button, Textarea } from './ui';

const REVIEW_TEXT: Record<ReviewDecision, { label: string; tone: string }> = {
  accepted: { label: 'принято', tone: 'bg-ok-soft text-ok' },
  changes: { label: 'на доработке', tone: 'bg-warn-soft text-warn' },
  reverted: { label: 'отменено', tone: 'bg-fail-soft text-fail' },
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
      void client.invalidateQueries({ queryKey: keys.file(record.projectId, 'backlog') });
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
        <span className="mr-1 text-[12.5px] font-medium text-text-3">Ревью</span>
        {record.review ? (
          <span
            className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${REVIEW_TEXT[record.review.decision].tone}`}
            title={record.review.comment ?? undefined}>
            {REVIEW_TEXT[record.review.decision].label} · {dateTime(record.review.at)}
          </span>
        ) : (
          <span className="text-[12.5px] text-text-3">
            необязательно: цикл не ждёт решения, без него ничего не произойдёт
          </span>
        )}
        <button
          type="button"
          aria-expanded={help}
          onClick={() => setHelp(!help)}
          className="text-[12.5px] text-ink hover:underline">
          {help ? 'скрыть' : 'что делают кнопки?'}
        </button>
        <span className="ml-auto flex gap-1.5">
          {record.review && !reopened ? (
            <Button size="sm" variant="ghost" onClick={() => setReopened(true)}>
              Изменить решение
            </Button>
          ) : null}
          {(!record.review || reopened) && hasCommits ? (
            <>
              <Button
                size="sm"
                icon={Check}
                busy={review.isPending && review.variables === 'accepted'}
                title="Отметить, что ты посмотрел и согласен. Только отметка: код, бэклог и цикл не меняются"
                onClick={() => review.mutate('accepted')}>
                Принять
              </Button>
              <Button
                size="sm"
                icon={MessageSquareWarning}
                title="Твой комментарий станет задачей первой в бэклоге: агент доработает эту итерацию следующей"
                onClick={() => setMode('changes')}>
                На доработку
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon={Undo2}
                className="text-fail"
                title="Отменить коммиты итерации через git revert: сразу, если цикл стоит, или задачей агенту, если идёт"
                onClick={() => setConfirmRevert(true)}>
                Отменить
              </Button>
            </>
          ) : null}
          {(!record.review || reopened) && canResume ? (
            <Button size="sm" icon={RotateCcw} onClick={() => setMode('resume-failed')}>
              Довести из ветки
            </Button>
          ) : null}
        </span>
      </div>
      {help ? (
        <ul className="flex flex-col gap-1 text-[12.5px] leading-relaxed text-text-2">
          <li>
            <span className="font-medium text-text">Принять</span> — только отметка «посмотрел, всё
            хорошо». Убирает итерацию из счётчика непросмотренных; код и цикл не трогает.
          </li>
          <li>
            <span className="font-medium text-text">На доработку</span> — напишешь, что не так, и
            это встанет первой задачей в бэклог: агент возьмёт её следующей.
          </li>
          <li>
            <span className="font-medium text-text">Отменить</span> — коммиты итерации отменяются
            новыми коммитами (git revert), история не переписывается. Цикл стоит — сразу; идёт —
            отмена встаёт агенту первой задачей.
          </li>
          {canResume ? (
            <li>
              <span className="font-medium text-text">Довести из ветки</span> — откатенная работа
              лежит в отдельной ветке; агент перенесёт нужное и исправит причину отката.
            </li>
          ) : null}
          <li>Ничего не нажимать — тоже нормально: цикл работает дальше.</li>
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
              mode === 'changes'
                ? 'Что поправить — уйдёт агенту первой задачей'
                : 'Уточнение для агента (необязательно)'
            }
            aria-label="Комментарий"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setMode(null)}>
              Отмена
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={mode === 'changes' && !comment.trim()}
              busy={review.isPending}
              onClick={() => review.mutate(mode)}>
              Поставить задачу
            </Button>
          </div>
        </div>
      ) : null}
      {review.isSuccess ? <p className="text-[12.5px] text-ok">{review.data.note}</p> : null}
      {review.error ? <p className="text-[12.5px] text-fail">{errorText(review.error)}</p> : null}
      <ConfirmDialog
        open={confirmRevert}
        onOpenChange={setConfirmRevert}
        title={`Отменить итерацию №${record.number}?`}
        confirmLabel="Отменить коммиты"
        busy={review.isPending}
        onConfirm={() => review.mutate('reverted')}>
        Если цикл остановлен, коммиты отменятся сразу через git revert — новыми коммитами, история
        не переписывается. Если цикл идёт, отмена встанет агенту первой задачей.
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
              aria-label="Закрыть">
              <X className="size-4" aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Изменения коммита</Dialog.Description>
          <div className="min-h-0 flex-1 overflow-auto bg-sunken px-4 py-3 font-mono text-[12px] leading-[1.55]">
            {patch.isPending ? <p className="text-text-3">Читаю коммит…</p> : null}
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
              <p className="mt-3 text-warn">
                Коммит большой: показана только часть, целиком — в git
              </p>
            ) : null}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
