import { Link } from '@tanstack/react-router';
import { Check, Eye, Undo2 } from 'lucide-react';
import { useState } from 'react';

import type { BacklogItemRecord } from '@shared/tasks';

import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useAction, useAwaitingCheck } from '../lib/queries';

import { Button, Textarea } from './ui';

// Сделанные задачи, которые ждут проверки человеком: принять или вернуть с замечанием. Блока нет, пока ждать нечего
export function AwaitingChecks({ projectId }: { projectId: string }) {
  const awaiting = useAwaitingCheck(projectId);
  const items = awaiting.data ?? [];
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="awaiting-check-title"
      className="flex flex-col rounded-lg border border-warn/40 bg-warn-soft/40 shadow-card">
      <header className="flex items-center gap-2 border-b border-warn/25 px-4 py-2.5">
        <Eye className="size-4 text-warn" aria-hidden />
        <h2 id="awaiting-check-title" className="text-[13.5px] font-semibold">
          {t('backlog:check.heading', { count: items.length })}
        </h2>
      </header>
      <ul className="flex flex-col divide-y divide-warn/20">
        {items.map(item => (
          <li key={item.id} className="px-4 py-3">
            <CheckDecision projectId={projectId} item={item} linked />
          </li>
        ))}
      </ul>
    </section>
  );
}

// Решение по одной задаче: «Принять» сразу, «Вернуть» — с замечанием, которое станет её подзадачей
export function CheckDecision({
  projectId,
  item,
  linked = false,
}: {
  projectId: string;
  item: BacklogItemRecord;
  // Название — ссылка на карточку задачи (в списке), а не просто текст (в самой карточке)
  linked?: boolean;
}) {
  const resolve = useAction('backlog.resolveCheck', () => [keys.backlog(projectId)]);
  const [returning, setReturning] = useState(false);
  const [comment, setComment] = useState('');
  const send = (action: 'accept' | 'return'): void =>
    resolve.mutate({ projectId, itemId: item.id, action, comment: comment.trim() });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          {linked ? (
            <Link
              to="/projects/$projectId/backlog"
              params={{ projectId }}
              search={{ item: item.id }}
              className="truncate text-[13.5px] font-medium hover:underline">
              {item.title}
            </Link>
          ) : (
            <span className="text-[13.5px] font-medium">{t('backlog:check.title')}</span>
          )}
          <span className="text-[12px] text-text-3">
            {item.note ? item.note : t('backlog:check.about')}
          </span>
        </div>
        {!returning ? (
          <div className="flex shrink-0 items-center gap-2">
            <Button
              size="sm"
              icon={Undo2}
              disabled={resolve.isPending}
              onClick={() => setReturning(true)}>
              {t('backlog:check.return')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={Check}
              busy={resolve.isPending}
              onClick={() => send('accept')}>
              {t('backlog:check.accept')}
            </Button>
          </div>
        ) : null}
      </div>
      {returning ? (
        <div className="flex flex-col gap-2">
          <Textarea
            autoFocus
            rows={3}
            aria-label={t('backlog:check.comment')}
            placeholder={t('backlog:check.commentPlaceholder')}
            value={comment}
            onChange={event => setComment(event.target.value)}
          />
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setReturning(false)}>
              {t('backlog:check.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              icon={Undo2}
              busy={resolve.isPending}
              disabled={!comment.trim()}
              onClick={() => send('return')}>
              {t('backlog:check.returnSend')}
            </Button>
          </div>
        </div>
      ) : null}
      {resolve.error ? <p className="text-[12.5px] text-fail">{errorText(resolve.error)}</p> : null}
    </div>
  );
}
