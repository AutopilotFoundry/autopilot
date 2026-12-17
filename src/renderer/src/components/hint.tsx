import { useQueryClient } from '@tanstack/react-query';
import { Lightbulb, X } from 'lucide-react';
import type { ReactNode } from 'react';

import type { AppSettings } from '@shared/api';

import { call } from '../lib/api';
import { t } from '../lib/i18n';
import { keys, useSettings } from '../lib/queries';

import { IconButton } from './ui';

// Подсказки первой настройки проекта. Закрытая подсказка запоминается в настройках приложения и больше
// не появляется ни в этом, ни в других окнах; «Скрыть все» закрывает весь набор разом
export const HINT_IDS = [
  'setup.folder',
  'setup.idea',
  'setup.repos',
  'setup.agent',
  'setup.fallbacks',
  'setup.models',
  'setup.tags',
  'setup.prompts',
] as const;
// Предложения (поделиться результатом): закрываются по одному, «Скрыть все подсказки» настройки их не трогает
export const OFFER_IDS = ['offer.share'] as const;
export type HintId = (typeof HINT_IDS)[number] | (typeof OFFER_IDS)[number];

export function useHintDismissal(): {
  dismissed: (id: HintId) => boolean;
  dismiss: (ids: readonly HintId[]) => void;
  ready: boolean;
} {
  const settings = useSettings();
  const client = useQueryClient();
  const hidden = settings.data?.dismissedHints ?? [];
  const dismiss = (ids: readonly HintId[]): void => {
    const current = client.getQueryData<AppSettings>(keys.settings);
    if (!current) return;
    const next: AppSettings = {
      ...current,
      dismissedHints: [...new Set([...current.dismissedHints, ...ids])],
    };
    // Подсказка исчезает сразу; если запись не удалась, настройки перечитываются и она вернётся
    client.setQueryData(keys.settings, next);
    void call('app.updateSettings', next).finally(
      () => void client.invalidateQueries({ queryKey: keys.settings }),
    );
  };
  return { dismissed: id => hidden.includes(id), dismiss, ready: settings.data !== undefined };
}

export function Hint({ id, title, children }: { id: HintId; title: string; children: ReactNode }) {
  const { dismissed, dismiss, ready } = useHintDismissal();
  if (!ready || dismissed(id)) return null;
  return (
    <aside
      aria-label={t('ui:hint.label', { title })}
      className="relative flex gap-3 rounded-lg border border-ink/25 bg-ink-soft/40 py-3 pr-11 pl-4">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-[13px] font-semibold text-text">{title}</p>
        <div className="flex flex-col gap-1.5 text-[13px] leading-relaxed text-text-2">
          {children}
        </div>
        <div className="mt-1 flex gap-4 text-[12.5px]">
          <button
            type="button"
            className="font-medium text-ink hover:underline"
            onClick={() => dismiss([id])}>
            {t('ui:hint.ok')}
          </button>
          <button
            type="button"
            className="text-text-3 hover:text-text-2"
            onClick={() => dismiss(HINT_IDS)}>
            {t('ui:hint.hideAll')}
          </button>
        </div>
      </div>
      <IconButton
        icon={X}
        label={t('ui:hint.close')}
        className="absolute top-2 right-2 size-7"
        onClick={() => dismiss([id])}
      />
    </aside>
  );
}
