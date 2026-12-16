import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import type { ReactNode } from 'react';

import { t } from '../lib/i18n';

import { Button } from './ui';

// Подтверждение решающих действий: немедленный стоп, отключение проекта, уборка правок в stash, удаление и
// переоткрытие задач, сброс требований и подобное — всё, что трудно отменить или что меняет ход цикла
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  onConfirm,
  busy = false,
  secondary,
  tone = 'danger',
  confirmDisabled = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  busy?: boolean;
  // Второе действие рядом с основным: например, стоп с откатом рядом со стопом с сохранением правок
  secondary?: { label: string; onClick: () => void; busy?: boolean };
  // Не всякое подтверждение разрушительно: передача указания агенту — обычное действие
  tone?: 'danger' | 'primary';
  confirmDisabled?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 data-[state=open]:animate-[fade_150ms_ease-out]" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-raised p-5 shadow-pop focus:outline-none">
          <Dialog.Title className="text-[16px] font-semibold">{title}</Dialog.Title>
          <Dialog.Description asChild>
            <div className="mt-2 text-[13.5px] leading-relaxed text-text-2">{children}</div>
          </Dialog.Description>
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="ghost">{t('ui:cancel')}</Button>
            </Dialog.Close>
            {secondary ? (
              <Button variant="danger" busy={secondary.busy ?? false} onClick={secondary.onClick}>
                {secondary.label}
              </Button>
            ) : null}
            <Button variant={tone} busy={busy} disabled={confirmDisabled} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
}

// Подтверждение решающего действия одной строкой: ask открывает окно, dialog кладётся в разметку компонента.
// Действие выполняется только после «Подтвердить»; окно закрывается сразу, итог виден по самому действию
export function useConfirm(): { ask: (request: ConfirmRequest) => void; dialog: ReactNode } {
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const dialog = (
    <ConfirmDialog
      open={request !== null}
      onOpenChange={open => {
        if (!open) setRequest(null);
      }}
      title={request?.title ?? ''}
      confirmLabel={request?.confirmLabel ?? ''}
      tone={request?.tone ?? 'danger'}
      onConfirm={() => {
        request?.onConfirm();
        setRequest(null);
      }}>
      {request?.body}
    </ConfirmDialog>
  );
  return { ask: setRequest, dialog };
}
