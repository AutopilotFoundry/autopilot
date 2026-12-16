import { useState } from 'react';

import type { LoopStatus, SlotStatus, SteerMode } from '@shared/loop';

import { errorText } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/queries';

import { AttachBar, AttachDropZone, useAttachments } from './attachments';
import { ConfirmDialog } from './confirm';
import { Textarea } from './ui';

const STEER_OPTIONS: SteerMode[] = ['continue', 'revert'];

// Слоты, где сейчас идёт итерация: к ним обращаются поправка и прерывание
export function busySlots(status: LoopStatus): SlotStatus[] {
  return status.slots.filter(
    slot =>
      slot.iteration !== null &&
      (slot.phase === 'working' ||
        slot.phase === 'verifying' ||
        slot.phase === 'fixing' ||
        slot.phase === 'waiting-limit'),
  );
}

// Выбор слота, когда работают несколько: подпись — номер и задача
function SlotPicker({
  slots,
  value,
  onChange,
}: {
  slots: SlotStatus[];
  value: number | null;
  onChange: (slot: number) => void;
}) {
  return (
    <div
      className="mt-3 flex flex-col gap-1.5"
      role="radiogroup"
      aria-label={t('progress:slot.pick')}>
      {slots.map(slot => (
        <button
          key={slot.slot}
          type="button"
          role="radio"
          aria-checked={value === slot.slot}
          onClick={() => onChange(slot.slot)}
          className="flex items-baseline gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-left transition-colors hover:border-line-strong aria-checked:border-ink aria-checked:bg-ink-soft">
          <span className="shrink-0 text-[12px] font-semibold text-text-2">
            {t('progress:slot.title', { slot: slot.slot })}
          </span>
          <span className="truncate text-[13px]">{slot.task ?? '—'}</span>
        </button>
      ))}
    </div>
  );
}

// Слот, к которому обратится действие: заданный, единственный за работой или выбранный человеком
function useTargetSlot(status: LoopStatus, fixed: number | null) {
  const busy = busySlots(status);
  const [chosen, setChosen] = useState<number | null>(null);
  const slot =
    fixed ?? (busy.some(entry => entry.slot === chosen) ? chosen : null) ?? busy[0]?.slot ?? null;
  return { busy, slot, choose: setChosen, ask: fixed === null && busy.length > 1 };
}

// Поправка агента на ходу: текст, вложения и режим — продолжить с правками итерации или откатить их. При параллельной
// работе — агенту выбранного слота
export function SteerDialog({
  projectId,
  status,
  slot: fixedSlot = null,
  open,
  onOpenChange,
}: {
  projectId: string;
  status: LoopStatus;
  slot?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const steer = useAction('loop.steer');
  const attachments = useAttachments(projectId);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<SteerMode>('continue');
  const target = useTargetSlot(status, fixedSlot);
  const phase =
    status.slots.length > 0
      ? (status.slots.find(entry => entry.slot === target.slot)?.phase ?? status.phase)
      : status.phase;
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        target.slot !== null && status.slots.length > 0
          ? t('progress:slot.steerTitle', { slot: target.slot })
          : t('layout:steerDialog')
      }
      confirmLabel={t('layout:send')}
      tone="primary"
      busy={steer.isPending}
      confirmDisabled={(!text.trim() && attachments.items.length === 0) || attachments.uploading}
      onConfirm={() =>
        steer.mutate(
          {
            projectId,
            text: text.trim() || t('layout:seeAttachments'),
            mode,
            attachments: attachments.items.map(item => item.file),
            ...(target.slot !== null && status.slots.length > 0 ? { slot: target.slot } : {}),
          },
          {
            onSettled: () => onOpenChange(false),
            onSuccess: () => {
              setText('');
              setMode('continue');
              attachments.clear();
            },
          },
        )
      }>
      <p>{t('layout:steerAbout')}</p>
      {target.ask ? (
        <SlotPicker slots={target.busy} value={target.slot} onChange={target.choose} />
      ) : null}
      <AttachDropZone attachments={attachments}>
        <Textarea
          aria-label={t('layout:instruction')}
          className="mt-3"
          rows={4}
          autoFocus
          placeholder={t('layout:steerPlaceholder')}
          value={text}
          onChange={event => setText(event.target.value)}
        />
      </AttachDropZone>
      <div className="mt-2">
        <AttachBar projectId={projectId} attachments={attachments} />
      </div>
      <div
        className="mt-3 flex flex-col gap-2"
        role="radiogroup"
        aria-label={t('layout:steerModeLabel')}>
        {STEER_OPTIONS.map(option => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={mode === option}
            disabled={option === 'revert' && phase !== 'working'}
            onClick={() => setMode(option)}
            className="flex flex-col gap-0.5 rounded-lg border border-line bg-raised px-3 py-2 text-left transition-colors hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50 aria-checked:border-ink aria-checked:bg-ink-soft">
            <span className="text-[13px] font-medium">{t(`layout:steerMode.${option}.title`)}</span>
            <span className="text-[12px] text-text-3">
              {option === 'revert' && phase !== 'working'
                ? t('layout:revertOnlyWorking')
                : t(`layout:steerMode.${option}.about`)}
            </span>
          </button>
        ))}
      </div>
      {steer.error ? (
        <p className="mt-2 text-[12.5px] text-fail">{errorText(steer.error)}</p>
      ) : null}
    </ConfirmDialog>
  );
}

// Прервать итерацию: её правки откатываются, цикл (или слот) берёт следующую работу
export function AbortDialog({
  projectId,
  status,
  slot: fixedSlot = null,
  open,
  onOpenChange,
}: {
  projectId: string;
  status: LoopStatus;
  slot?: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const abort = useAction('loop.abortIteration');
  const target = useTargetSlot(status, fixedSlot);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        target.slot !== null && status.slots.length > 0
          ? t('progress:slot.abortTitle', { slot: target.slot })
          : t('layout:abortDialog')
      }
      confirmLabel={t('layout:abort')}
      busy={abort.isPending}
      onConfirm={() =>
        abort.mutate(
          {
            projectId,
            ...(target.slot !== null && status.slots.length > 0 ? { slot: target.slot } : {}),
          },
          { onSettled: () => onOpenChange(false) },
        )
      }>
      {t('layout:abortAbout')}
      {abort.error ? (
        <p className="mt-2 text-[12.5px] text-fail">{errorText(abort.error)}</p>
      ) : null}
      {target.ask ? (
        <SlotPicker slots={target.busy} value={target.slot} onChange={target.choose} />
      ) : null}
    </ConfirmDialog>
  );
}
