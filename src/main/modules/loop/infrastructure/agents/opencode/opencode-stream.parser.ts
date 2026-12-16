import { z } from 'zod';

import type { AgentEvent, AgentEventKind } from '@shared/loop';

import { t } from '../../../../../shared/i18n';
import type { AgentLimitSignal, SessionTokens } from '../../../application/ports/agent-runner.port';
import type { AgentOutputParser } from '../cli-session';
import { LineBuffer } from '../cli-session';

// События `opencode run --format json`: одна строка — одно событие с полем type
const tokensSchema = z.object({
  input: z.number().default(0),
  output: z.number().default(0),
  reasoning: z.number().default(0),
  cache: z.object({ read: z.number().default(0), write: z.number().default(0) }).default({}),
});

const toolState = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('completed'),
    input: z.unknown(),
    output: z.string().default(''),
  }),
  z.object({ status: z.literal('error'), input: z.unknown(), error: z.string() }),
]);

const errorSchema = z.object({
  type: z.string().optional(),
  message: z.string(),
  status: z.number().optional(),
  retryAfterMs: z.number().optional(),
});

const line = z.discriminatedUnion('type', [
  z.object({ type: z.literal('step_start'), sessionID: z.string() }),
  z.object({
    type: z.literal('step_finish'),
    part: z.object({
      messageID: z.string(),
      reason: z.string().optional(),
      cost: z.number().optional(),
      tokens: tokensSchema.optional(),
    }),
  }),
  z.object({
    type: z.literal('text'),
    part: z.object({ messageID: z.string(), text: z.string() }),
  }),
  z.object({ type: z.literal('reasoning'), part: z.object({ text: z.string() }) }),
  z.object({
    type: z.literal('tool_use'),
    part: z.object({ tool: z.string(), state: toolState }),
  }),
  z.object({
    type: z.literal('retry'),
    attempt: z.number(),
    error: z.object({ message: z.string() }),
  }),
  z.object({ type: z.literal('error'), error: errorSchema }),
]);

// Поля входа инструмента, которые лучше всего описывают действие: команда, файл, шаблон поиска, адрес
const INPUT_SUMMARY_KEYS = [
  'command',
  'filePath',
  'path',
  'pattern',
  'url',
  'query',
  'description',
];

type Draft = Omit<AgentEvent, 'seq'>;

function draft(
  kind: AgentEventKind,
  text: string,
  tool: string | null = null,
  isError = false,
): Draft {
  return { at: new Date().toISOString(), kind, text, tool, isError };
}

export class OpenCodeStreamParser implements AgentOutputParser {
  // OpenCode сообщает стоимость и токены каждого шага; ход — шаг модели
  public readonly usage: { costUsd: number | null; turns: number | null } = {
    costUsd: null,
    turns: null,
  };
  // Шаг, завершённый не ради вызова инструментов, — итог сессии
  public finished = false;
  // Сессия OpenCode продолжается флагом --session
  public sessionId: string | null = null;
  // Лимит приходит событием error со статусом 429 и сроком повтора
  public limit: AgentLimitSignal | null = null;
  public readonly errors: string[] = [];
  // Ответ — текст последнего сообщения модели, в котором был текст
  public answer: string | null = null;
  public tokens: SessionTokens | null = null;
  private answerMessage: string | null = null;
  private readonly lines: LineBuffer;

  public constructor(
    private readonly emit: (event: AgentEvent) => void,
    private readonly model: string,
  ) {
    this.lines = new LineBuffer(text => this.handle(text));
  }

  public push(chunk: string): void {
    this.lines.push(chunk);
  }

  public flush(): void {
    this.lines.flush();
  }

  private handle(raw: string): void {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      // Не JSON: сообщение CLI вне потока (ошибка запуска, неизвестная модель)
      if (raw.trim()) {
        this.errors.push(raw.trim());
        this.publish(draft('system', raw.trim()));
      }
      return;
    }
    const parsed = line.safeParse(json);
    if (!parsed.success) return;
    const entry = parsed.data;
    switch (entry.type) {
      case 'step_start':
        if (this.sessionId === null) {
          this.sessionId = entry.sessionID;
          this.publish(draft('system', t('journal:agent.opencodeStarted', { model: this.model })));
        }
        return;
      case 'step_finish':
        this.countStep(entry.part.cost ?? 0, entry.part.tokens ?? null);
        if (entry.part.reason !== 'tool-calls') this.finished = true;
        return;
      case 'text':
        this.collectAnswer(entry.part.messageID, entry.part.text);
        if (entry.part.text.trim()) this.publish(draft('text', entry.part.text.trim()));
        return;
      case 'reasoning':
        return;
      case 'tool_use': {
        const { tool, state } = entry.part;
        this.publish(draft('tool', summarizeInput(state.input) ?? tool, tool));
        if (state.status === 'error') this.publish(draft('tool-result', state.error, null, true));
        else if (state.output.trim()) this.publish(draft('tool-result', state.output));
        return;
      }
      case 'retry':
        this.publish(
          draft(
            'system',
            t('journal:agent.retry', { attempt: entry.attempt, error: entry.error.message }),
            null,
            true,
          ),
        );
        return;
      case 'error':
        this.finished = true;
        this.errors.push(entry.error.message);
        if (entry.error.status === 429 && this.limit === null)
          this.limit = {
            text: entry.error.message,
            resetsAt:
              entry.error.retryAfterMs === undefined
                ? null
                : new Date(Date.now() + entry.error.retryAfterMs),
          };
        this.publish(draft('result', entry.error.message, null, true));
        return;
    }
  }

  // Текст одного сообщения приходит частями: ответ — части последнего сообщения, в котором был текст
  private collectAnswer(messageID: string, text: string): void {
    if (!text.trim()) return;
    if (this.answerMessage !== messageID) {
      this.answerMessage = messageID;
      this.answer = text.trim();
      return;
    }
    this.answer = `${this.answer ?? ''}\n${text.trim()}`;
  }

  private publish(event: Draft): void {
    this.emit({ ...event, seq: 0 });
  }

  private countStep(cost: number, tokens: z.infer<typeof tokensSchema> | null): void {
    this.usage.turns = (this.usage.turns ?? 0) + 1;
    this.usage.costUsd = (this.usage.costUsd ?? 0) + cost;
    if (tokens === null) return;
    const previous = this.tokens?.models[0];
    // Рассуждения оплачиваются как вывод; контекст шага — свежий вход и прочитанное из кэша
    const context = tokens.input + tokens.cache.read + tokens.cache.write;
    this.tokens = {
      models: [
        {
          model: this.model,
          inputTokens: (previous?.inputTokens ?? 0) + tokens.input,
          outputTokens: (previous?.outputTokens ?? 0) + tokens.output + tokens.reasoning,
          cacheReadTokens: (previous?.cacheReadTokens ?? 0) + tokens.cache.read,
          cacheWriteTokens: (previous?.cacheWriteTokens ?? 0) + tokens.cache.write,
          costUsd: (previous?.costUsd ?? 0) + cost,
        },
      ],
      peakContext: Math.max(this.tokens?.peakContext ?? 0, context),
      contextWindow: null,
      requests: (this.tokens?.requests ?? 0) + 1,
    };
  }
}

// Короткое описание вызова инструмента по его входу; null — вход ничего не говорит, хватит имени
function summarizeInput(input: unknown): string | null {
  const fields = z.record(z.string(), z.unknown()).safeParse(input);
  if (!fields.success) return null;
  for (const key of INPUT_SUMMARY_KEYS) {
    const value = fields.data[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}
