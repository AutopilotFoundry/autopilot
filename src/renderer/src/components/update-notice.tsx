import { ArrowUpCircle, X } from 'lucide-react';
import { useState } from 'react';

import { isNewerVersion } from '@shared/version';

import { call } from '../lib/api';
import { t } from '../lib/i18n';
import { useUpdate } from '../lib/queries';

// Карточка в боковой панели: вышла новая версия — ссылка на релиз. Скрывается до следующей версии
export function UpdateNotice() {
  const update = useUpdate();
  const [hidden, setHidden] = useState<string | null>(readHidden);
  const state = update.data;
  if (!state?.latest || !isNewerVersion(state.latest, state.current) || hidden === state.latest)
    return null;
  return (
    <div className="mx-2 mb-1 flex items-start gap-2.5 rounded-lg border border-ink/40 bg-ink-soft px-3 py-2.5">
      <ArrowUpCircle className="mt-0.5 size-4 shrink-0 text-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium">
          {t('ui:update.released', { version: state.latest })}
        </p>
        <p className="text-[12px] text-text-3">
          {t('ui:update.current', { version: state.current })}
        </p>
        <button
          type="button"
          onClick={() => void call('app.openRelease', null)}
          className="mt-1 text-[12.5px] font-medium text-ink hover:underline">
          {t('ui:update.open')}
        </button>
      </div>
      <button
        type="button"
        aria-label={t('ui:update.hide')}
        title={t('ui:update.hide')}
        onClick={() => {
          setHidden(state.latest);
          writeHidden(state.latest);
        }}
        className="inline-flex size-6 items-center justify-center rounded text-text-3 hover:text-text">
        <X className="size-3.5" aria-hidden />
      </button>
    </div>
  );
}

// Скрытая версия помнится в этом окне между запусками; без хранилища карточка просто вернётся
const HIDDEN_KEY = 'update.hidden';

function readHidden(): string | null {
  try {
    return localStorage.getItem(HIDDEN_KEY);
  } catch {
    return null;
  }
}

function writeHidden(version: string | null): void {
  try {
    if (version) localStorage.setItem(HIDDEN_KEY, version);
  } catch {
    // Хранилище недоступно: скрытие действует до перезапуска окна
  }
}

// Версия приложения внизу боковой панели: по ней видно, какая сборка запущена; щелчок проверяет обновления
export function AppVersion() {
  const update = useUpdate();
  const [checking, setChecking] = useState(false);
  const current = update.data?.current;
  if (!current) return null;
  return (
    <button
      type="button"
      title={t('ui:update.check')}
      disabled={checking}
      onClick={() => {
        setChecking(true);
        void call('app.checkUpdate', null).finally(() => setChecking(false));
      }}
      className="px-2.5 pt-1 text-left font-mono text-[11.5px] text-text-3 tabular transition-colors hover:text-text-2 disabled:cursor-wait">
      Autopilot {current}
      {checking ? t('ui:update.checking') : ''}
    </button>
  );
}
