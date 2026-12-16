import { randomInt } from 'node:crypto';

import type { TelegramLink } from '@shared/api';

import type { SettingsRepository } from '../../modules/settings';
import {
  DOWNLOAD_LIMIT_BYTES,
  escapeHtml,
  TelegramApiError,
} from '../../platform/telegram/telegram-client';
import type {
  OutgoingMessage,
  TelegramClient,
  TelegramMessage,
  TelegramUpdate,
} from '../../platform/telegram/telegram-client';
import { DomainError } from '../../shared/domain-error';
import { t } from '../../shared/i18n';

import type { IncomingFile, Reply, TelegramCommands } from './telegram-commands';
import { botCommands, isMenuText, menuKeyboard, welcomeText } from './telegram-commands';

const IDLE_MS = 5_000;
const RETRY_MS = 10_000;
// Токен отозван или неверен: не долбим API, а ждём, пока человек его сменит
const AUTH_RETRY_MS = 60_000;
const LINK_TTL_MS = 10 * 60_000;
const LINK_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Команды, отправленные, пока приложение было закрыто, не исполняются: через час «/run» уже не то, что хотел человек
const STALE_MESSAGE_SEC = 120;
// Сообщения одного альбома приходят подряд; после паузы альбом считается полным
const ALBUM_WAIT_MS = 1500;

// Бот Telegram: длинный опрос getUpdates, пока задан токен. Исполняет команды только из привязанного чата;
// чат привязывается кодом, который приложение показывает в настройках (ссылка t.me/бот?start=КОД)
export class TelegramBot {
  private readonly abort = new AbortController();
  private token: string | null = null;
  private botName: string | null = null;
  private offset = 0;
  private link: { code: string; expiresAt: number } | null = null;
  // Живая панель — последнее сообщение бота с кнопками навигации. Хранится в памяти: после перезапуска первое нажатие открывает новую
  private panelId: number | null = null;
  private readonly albums = new Map<
    string,
    { files: IncomingFile[]; caption: string; timer: NodeJS.Timeout | null }
  >();

  public constructor(
    private readonly client: TelegramClient,
    private readonly settings: SettingsRepository,
    private readonly commands: TelegramCommands,
  ) {}

  public start(): void {
    void this.poll();
  }

  public stop(): void {
    this.abort.abort();
  }

  // Код привязки для окна настроек; новый код отменяет прежний
  public async createLink(): Promise<TelegramLink> {
    const token = this.settings.telegramToken();
    if (!token) throw new DomainError('telegram-token-missing', t('errors:telegramTokenMissing'));
    const { username } = await this.client.me(token).catch((error: unknown) => {
      throw new DomainError(
        'telegram-token-invalid',
        t('errors:telegramTokenInvalid', {
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    });
    const code = Array.from(
      { length: 8 },
      () => LINK_ALPHABET[randomInt(LINK_ALPHABET.length)],
    ).join('');
    this.link = { code, expiresAt: Date.now() + LINK_TTL_MS };
    return {
      url: `https://t.me/${username}?start=${code}`,
      code,
      botName: username,
      expiresAt: new Date(this.link.expiresAt).toISOString(),
    };
  }

  private async poll(): Promise<void> {
    const startedAt = Math.floor(Date.now() / 1000);
    while (!this.abort.signal.aborted) {
      const token = this.settings.telegramToken();
      if (!token) {
        this.token = null;
        await this.sleep(IDLE_MS);
        continue;
      }
      try {
        if (token !== this.token) await this.connect(token);
        const updates = await this.client.updates(token, this.offset, this.abort.signal);
        for (const update of updates) {
          this.offset = update.update_id + 1;
          await this.handle(token, update, startedAt).catch((error: unknown) =>
            console.error('[telegram]', error),
          );
        }
      } catch (error) {
        if (this.abort.signal.aborted) return;
        const unauthorized =
          error instanceof TelegramApiError && (error.status === 401 || error.status === 404);
        console.warn('[telegram]', error instanceof Error ? error.message : error);
        await this.sleep(unauthorized ? AUTH_RETRY_MS : RETRY_MS);
      }
    }
  }

  // Смена языка: меню команд бота пересобирается на новом языке. Кнопки внизу чата обновятся со следующей
  // клавиатурой, а до того старые подписи распознаются на любом языке
  public async refreshLocale(): Promise<void> {
    if (this.token) await this.client.setCommands(this.token, botCommands());
  }

  // Новый токен: другой бот, своё меню команд и своя очередь обновлений
  private async connect(token: string): Promise<void> {
    this.botName = (await this.client.me(token)).username;
    this.token = token;
    this.offset = 0;
    await this.client.setCommands(token, botCommands());
  }

  private async handle(token: string, update: TelegramUpdate, startedAt: number): Promise<void> {
    const { telegram } = this.settings.get();
    const message = update.message;
    if (message && (message.photo || message.document)) {
      if (message.date < startedAt - STALE_MESSAGE_SEC) return;
      const chatId = String(message.chat.id);
      const reply = this.reply(token, chatId, null, null);
      if (chatId !== telegram.chatId || !telegram.control) {
        await reply.open({
          text: t('telegram:bot.notLinked'),
        });
        return;
      }
      await this.collectMedia(token, message, reply);
      return;
    }
    if (message?.text) {
      if (message.date < startedAt - STALE_MESSAGE_SEC) return;
      const chatId = String(message.chat.id);
      const reply = this.reply(token, chatId, null, null);
      const parsed = this.parseCommand(message.text);
      const service = parsed !== null || isMenuText(message.text);
      if (
        parsed?.name === 'start' &&
        parsed.args &&
        (await this.tryLink(chatId, parsed.args, reply))
      )
        return;
      if (chatId !== telegram.chatId) {
        await reply.open({
          text: t('telegram:bot.foreign'),
        });
        return;
      }
      if (!telegram.control) {
        await reply.open({
          text: t('telegram:bot.controlOff'),
        });
        return;
      }
      // Команды и нажатия меню — служебные: убираются из чата, остаётся только панель. Свой текст человека не трогаем
      if (service) await this.client.remove(token, chatId, message.message_id);
      if (parsed) await this.commands.command(parsed.name, parsed.args, reply);
      else await this.commands.text(message.text, reply);
      return;
    }
    const callback = update.callback_query;
    if (callback?.message) {
      const chatId = String(callback.message.chat.id);
      const reply = this.reply(token, chatId, callback.message.message_id, callback.id);
      if (chatId !== telegram.chatId || !telegram.control) {
        await reply.toast(t('telegram:bot.notLinkedToast'));
        return;
      }
      await this.commands.callback(callback.data ?? '', reply);
      await reply.toast('');
    }
  }

  // Фото и документы: альбом приходит пачкой сообщений с общим media_group_id — бот ждёт, пока придут все,
  // и передаёт их одним сообщением с подписью альбома
  private async collectMedia(token: string, message: TelegramMessage, reply: Reply): Promise<void> {
    let file: IncomingFile;
    try {
      file = await this.downloadFile(token, message);
    } catch (error) {
      await reply.open({
        text: t('telegram:bot.fileFailed', {
          error: escapeHtml(error instanceof Error ? error.message : String(error)),
        }),
      });
      return;
    }
    const group = message.media_group_id;
    if (!group) {
      await this.commands.text(message.caption ?? '', reply, [file]);
      return;
    }
    const album = this.albums.get(group) ?? { files: [], caption: '', timer: null };
    album.files.push(file);
    if (message.caption) album.caption = message.caption;
    if (album.timer) clearTimeout(album.timer);
    album.timer = setTimeout(() => {
      this.albums.delete(group);
      void this.commands
        .text(album.caption, reply, album.files)
        .catch((error: unknown) => console.error('[telegram]', error));
    }, ALBUM_WAIT_MS);
    this.albums.set(group, album);
  }

  private async downloadFile(token: string, message: TelegramMessage): Promise<IncomingFile> {
    // У фото Telegram присылает несколько размеров: берётся самый крупный
    const photo = message.photo?.reduce((best, size) =>
      size.width * size.height > best.width * best.height ? size : best,
    );
    const source = photo ?? message.document;
    if (!source) throw new Error(t('telegram:bot.noFile'));
    if ((source.file_size ?? 0) > DOWNLOAD_LIMIT_BYTES)
      throw new Error(t('telegram:bot.fileTooBig'));
    const name = photo
      ? `photo-${message.message_id}.jpg`
      : (message.document?.file_name ?? `file-${message.message_id}`);
    return { name, data: await this.client.download(token, source.file_id) };
  }

  private async tryLink(chatId: string, code: string, reply: Reply): Promise<boolean> {
    const link = this.link;
    if (!link || link.expiresAt < Date.now() || code.trim().toUpperCase() !== link.code) {
      await reply.open({
        text: t('telegram:bot.badCode'),
      });
      return true;
    }
    this.link = null;
    await this.settings.setTelegramChat(chatId);
    await reply.open({ ...menuKeyboard(), text: welcomeText() });
    return true;
  }

  // «/run@AutopilotBot royalis» → run и аргументы; не команда — null
  private parseCommand(text: string): { name: string; args: string } | null {
    const match = /^\/([a-z_]+)(?:@(\S+))?(?:\s+([\s\S]*))?$/i.exec(text.trim());
    if (!match?.[1]) return null;
    if (match[2] && this.botName && match[2].toLowerCase() !== this.botName.toLowerCase())
      return null;
    return { name: match[1].toLowerCase(), args: match[3]?.trim() ?? '' };
  }

  private reply(
    token: string,
    chatId: string,
    messageId: number | null,
    callbackId: string | null,
  ): Reply {
    let answered = false;
    const open = async (message: OutgoingMessage): Promise<void> => {
      // Сообщение с клавиатурой меню панелью не становится: удали его — и клавиатура может пропасть у части клиентов
      if (message.keyboard) {
        await this.client.send(token, chatId, message);
        return;
      }
      const previous = this.panelId;
      this.panelId = await this.client.send(token, chatId, message);
      if (previous !== null) await this.client.remove(token, chatId, previous);
    };
    return {
      open,
      update: async message => {
        // Кнопка под уведомлением: само уведомление остаётся в истории, ответ уходит в новую панель
        if (messageId === null || messageId !== this.panelId) return open(message);
        this.panelId = messageId;
        await this.client.edit(token, chatId, messageId, message);
      },
      // Ответ на нажатие кнопки обязателен один раз: иначе кнопка крутит часики
      toast: async text => {
        if (callbackId === null || answered) return;
        answered = true;
        await this.client
          .answerCallback(token, callbackId, text || undefined)
          .catch(() => undefined);
      },
    };
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => {
      const timer = setTimeout(resolve, ms);
      this.abort.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}
