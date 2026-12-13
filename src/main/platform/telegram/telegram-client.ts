import { z } from 'zod';

// Клиент Telegram Bot API: только нужные боту вызовы, ответы проверяются схемами.
// Токен приходит на каждый вызов: человек может сменить или удалить его, пока бот работает
const API = 'https://api.telegram.org';
const REQUEST_TIMEOUT_MS = 15_000;
// Длинный опрос: Telegram держит запрос до этого времени, пока не придёт сообщение
export const POLL_TIMEOUT_SEC = 25;
export const MESSAGE_LIMIT = 4000;

const userSchema = z.object({
  id: z.number(),
  username: z.string().optional(),
  first_name: z.string().optional(),
});
const chatSchema = z.object({ id: z.number(), type: z.string() });
const messageSchema = z.object({
  message_id: z.number(),
  date: z.number(),
  chat: chatSchema,
  from: userSchema.optional(),
  text: z.string().optional(),
});
const callbackSchema = z.object({
  id: z.string(),
  from: userSchema,
  data: z.string().optional(),
  message: messageSchema.optional(),
});
const updateSchema = z.object({
  update_id: z.number(),
  message: messageSchema.optional(),
  callback_query: callbackSchema.optional(),
});
const envelope = <T extends z.ZodTypeAny>(result: T) =>
  z.object({ ok: z.boolean(), result: result.optional(), description: z.string().optional() });

export type TelegramUpdate = z.infer<typeof updateSchema>;
export type TelegramMessage = z.infer<typeof messageSchema>;

export interface InlineButton {
  text: string;
  data: string;
}

export interface OutgoingMessage {
  text: string;
  // Ряды кнопок под сообщением; data не длиннее 64 байт
  buttons?: InlineButton[][];
  // Постоянная клавиатура внизу чата вместо поля ввода команд; с buttons в одном сообщении не сочетается
  keyboard?: string[][];
  // Серый текст в пустом поле ввода, пока показана клавиатура
  placeholder?: string;
}

export class TelegramApiError extends Error {
  public constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export class TelegramClient {
  public async me(token: string): Promise<{ username: string }> {
    const user = await this.call(token, 'getMe', {}, userSchema);
    if (!user.username) throw new TelegramApiError(0, 'У бота нет имени пользователя');
    return { username: user.username };
  }

  public updates(token: string, offset: number, signal: AbortSignal): Promise<TelegramUpdate[]> {
    return this.call(
      token,
      'getUpdates',
      { offset, timeout: POLL_TIMEOUT_SEC, allowed_updates: ['message', 'callback_query'] },
      z.array(updateSchema),
      {
        signal: AbortSignal.any([signal, AbortSignal.timeout((POLL_TIMEOUT_SEC + 10) * 1000)]),
      },
    );
  }

  // Возвращает номер сообщения: по нему бот потом правит или убирает свою панель
  public async send(token: string, chatId: string, message: OutgoingMessage): Promise<number> {
    const sent = await this.call(
      token,
      'sendMessage',
      { chat_id: chatId, ...this.body(message) },
      messageSchema,
    );
    return sent.message_id;
  }

  // Сообщения старше двух суток Telegram удалить не даёт: такие остаются, это не ошибка для бота
  public async remove(token: string, chatId: string, messageId: number): Promise<void> {
    await this.call(
      token,
      'deleteMessage',
      { chat_id: chatId, message_id: messageId },
      z.unknown(),
    ).catch(() => undefined);
  }

  // Правка сообщения с кнопками: карточка проекта обновляется на месте, а не плодит новые
  public async edit(
    token: string,
    chatId: string,
    messageId: number,
    message: OutgoingMessage,
  ): Promise<void> {
    try {
      await this.call(
        token,
        'editMessageText',
        { chat_id: chatId, message_id: messageId, ...this.body(message) },
        z.unknown(),
      );
    } catch (error) {
      // Тот же текст и кнопки: Telegram отвечает ошибкой, хотя показывать нечего нового
      if (error instanceof TelegramApiError && error.message.includes('not modified')) return;
      throw error;
    }
  }

  public async answerCallback(token: string, callbackId: string, text?: string): Promise<void> {
    await this.call(
      token,
      'answerCallbackQuery',
      { callback_query_id: callbackId, ...(text ? { text } : {}) },
      z.unknown(),
    );
  }

  public async setCommands(
    token: string,
    commands: { command: string; description: string }[],
  ): Promise<void> {
    await this.call(token, 'setMyCommands', { commands }, z.unknown());
  }

  private body(message: OutgoingMessage): Record<string, unknown> {
    return {
      text:
        message.text.length > MESSAGE_LIMIT
          ? `${message.text.slice(0, MESSAGE_LIMIT)}…`
          : message.text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(message.buttons
        ? {
            reply_markup: {
              inline_keyboard: message.buttons.map(row =>
                row.map(button => ({ text: button.text, callback_data: button.data })),
              ),
            },
          }
        : {}),
      ...(message.keyboard
        ? {
            reply_markup: {
              keyboard: message.keyboard.map(row => row.map(text => ({ text }))),
              resize_keyboard: true,
              is_persistent: true,
              ...(message.placeholder ? { input_field_placeholder: message.placeholder } : {}),
            },
          }
        : {}),
    };
  }

  private async call<T extends z.ZodTypeAny>(
    token: string,
    method: string,
    body: unknown,
    result: T,
    options: { signal?: AbortSignal } = {},
  ): Promise<z.infer<T>> {
    const response = await fetch(`${API}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: options.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const parsed = envelope(result).safeParse(await response.json().catch(() => null));
    if (!parsed.success)
      throw new TelegramApiError(response.status, `Telegram ${method}: неожиданный ответ`);
    if (!parsed.data.ok)
      throw new TelegramApiError(
        response.status,
        `Telegram ${method}: ${parsed.data.description ?? response.status}`,
      );
    return parsed.data.result;
  }
}

// Текст для parse_mode HTML: Telegram требует экранировать только эти три символа
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
