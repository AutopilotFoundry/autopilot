import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';

import type { AppPlatform, RendererBridge } from '../shared/api';
import { DEFAULT_LOCALE, isLocale } from '../shared/i18n/locale';
import { API_INVOKE_CHANNEL, LOCALE_ARGUMENT, LOOP_EVENT_CHANNEL } from '../shared/ipc';
import type { LoopEvent } from '../shared/loop';

// Мост открывает интерфейсу ровно два действия: вызов API по имени и подписку на события цикла
const platform: AppPlatform =
  process.platform === 'darwin' || process.platform === 'win32' ? process.platform : 'linux';

// Язык на момент открытия окна главный процесс передаёт аргументом: окно сразу рисуется на нём, без мигания
const localeArgument = process.argv.find(argument => argument.startsWith(LOCALE_ARGUMENT));
const locale = localeArgument?.slice(LOCALE_ARGUMENT.length) ?? '';

const bridge: RendererBridge = {
  platform,
  locale: isLocale(locale) ? locale : DEFAULT_LOCALE,
  invoke: (channel, input) => ipcRenderer.invoke(API_INVOKE_CHANNEL, channel, input),
  subscribe(listener) {
    const handler = (_event: IpcRendererEvent, payload: LoopEvent): void => listener(payload);
    ipcRenderer.on(LOOP_EVENT_CHANNEL, handler);
    return () => {
      ipcRenderer.removeListener(LOOP_EVENT_CHANNEL, handler);
    };
  },
};

contextBridge.exposeInMainWorld('loop', bridge);
