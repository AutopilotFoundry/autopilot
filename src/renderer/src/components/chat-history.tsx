import * as Dialog from '@radix-ui/react-dialog';
import { History } from 'lucide-react';
import { useState } from 'react';

import type { ChatArchiveEntry } from '@shared/chat';

import { errorText } from '../lib/api';
import { keys, useAction, useChatArchives } from '../lib/queries';

import { ConfirmDialog } from './confirm';
import { Button } from './ui';

// Разговор, который при возврате стоит заметно: первое сообщение заново загружает весь контекст сессии
const HEAVY_CONTEXT = 50_000;

// Прежние обсуждения проекта: вернуться к любому, текущий при этом уходит в архив
export function ChatHistory({ projectId, disabled }: { projectId: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [heavy, setHeavy] = useState<ChatArchiveEntry | null>(null);
  const archives = useChatArchives(projectId, open);
  const restore = useAction('chat.restore', () => [
    keys.chat(projectId),
    keys.chatArchives(projectId),
  ]);
  const pick = (entry: ChatArchiveEntry): void => {
    if (entry.contextTokens === null || entry.contextTokens >= HEAVY_CONTEXT) {
      setHeavy(entry);
      return;
    }
    back(entry);
  };
  const back = (entry: ChatArchiveEntry): void =>
    restore.mutate(
      { projectId, archiveId: entry.id },
      {
        onSuccess: () => {
          setHeavy(null);
          setOpen(false);
        },
      },
    );
  return (
    <>
      <Button variant="ghost" icon={History} disabled={disabled} onClick={() => setOpen(true)}>
        История
      </Button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-[fade_150ms_ease-out]" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100vh-48px)] w-[min(640px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border border-line bg-raised shadow-pop focus:outline-none">
            <Dialog.Title className="px-6 pt-5 text-[16px] font-semibold">
              Прежние разговоры
            </Dialog.Title>
            <Dialog.Description className="px-6 pt-1 text-[12.5px] text-text-3">
              Вернись к любому: текущий разговор уйдёт в архив и тоже останется здесь.
            </Dialog.Description>
            <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-4 py-4">
              {archives.isPending ? <p className="px-2 text-text-3">Загрузка…</p> : null}
              {archives.data?.length === 0 ? (
                <p className="px-2 text-[13px] text-text-3">
                  Архив пуст: прежний разговор попадает сюда после «Нового разговора».
                </p>
              ) : null}
              {(archives.data ?? []).map(entry => (
                <button
                  key={entry.id}
                  type="button"
                  disabled={restore.isPending}
                  onClick={() => pick(entry)}
                  className="flex flex-col gap-1 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:border-line hover:bg-surface">
                  <span className="line-clamp-2 text-[13.5px] font-medium">{entry.title}</span>
                  <span className="flex flex-wrap gap-x-3 text-[12px] text-text-3">
                    <span>{entry.lastAt ? new Date(entry.lastAt).toLocaleString('ru') : ''}</span>
                    <span>{entry.messages} сообщ.</span>
                    <ContextLabel entry={entry} />
                  </span>
                </button>
              ))}
              {restore.error ? (
                <p className="px-2 text-[12.5px] text-fail">{errorText(restore.error)}</p>
              ) : null}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <ConfirmDialog
        open={heavy !== null}
        onOpenChange={value => {
          if (!value) setHeavy(null);
        }}
        tone="primary"
        title="Разговор большой"
        confirmLabel="Вернуться"
        busy={restore.isPending}
        onConfirm={() => {
          if (heavy) back(heavy);
        }}>
        {heavy ? (
          <>
            {heavy.contextTokens === null
              ? 'Размер контекста этого разговора неизвестен: он может быть очень большим.'
              : `Контекст этого разговора — ~${thousands(heavy.contextTokens)} тыс. токенов.`}{' '}
            Первое же сообщение заново загрузит его целиком: кэш прежней сессии к этому времени
            истёк, поэтому оно обойдётся заметно дороже обычного, а каждое следующее перечитывает
            тот же объём. Если нужна только суть — дешевле начать новый разговор и пересказать её.
          </>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

// Размер неизвестен у разговора без стенограммы сессии: показывается честно, без оценки
function ContextLabel({ entry }: { entry: ChatArchiveEntry }) {
  if (entry.contextTokens === null) return <span className="text-warn">контекст неизвестен</span>;
  const heavy = entry.contextTokens >= HEAVY_CONTEXT;
  return (
    <span className={heavy ? 'text-warn' : undefined}>
      контекст ~{thousands(entry.contextTokens)} тыс.
    </span>
  );
}

function thousands(tokens: number): string {
  return String(Math.max(1, Math.round(tokens / 1000)));
}
