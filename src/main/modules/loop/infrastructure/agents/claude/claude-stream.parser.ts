import { z } from 'zod';

import type { AgentEvent, AgentEventKind, ModelUsage } from '@shared/loop';

import { t } from '../../../../../shared/i18n';
import type { AgentLimitSignal, SessionTokens } from '../../../application/ports/agent-runner.port';

// Строки stream-json CLI Claude Code: разбираются только поля, нужные окну; остальное пропускается
const textBlock = z.object({ type: z.literal('text'), text: z.string() });
const toolUseBlock = z.object({
  type: z.literal('tool_use'),
  name: z.string(),
  input: z.unknown(),
});
const toolResultBlock = z.object({
  type: z.literal('tool_result'),
  content: z
    .union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))])
    .optional(),
  is_error: z.boolean().optional(),
});
const block = z.union([textBlock, toolUseBlock, toolResultBlock, z.object({ type: z.string() })]);

const messageUsage = z.object({
  input_tokens: z.number().default(0),
  output_tokens: z.number().default(0),
  cache_read_input_tokens: z.number().default(0),
  cache_creation_input_tokens: z.number().default(0),
});
// Итог сессии по моделям, включая субагентов и служебную быструю модель CLI
const modelUsageEntry = z.object({
  inputTokens: z.number().default(0),
  outputTokens: z.number().default(0),
  cacheReadInputTokens: z.number().default(0),
  cacheCreationInputTokens: z.number().default(0),
  costUSD: z.number().optional(),
  contextWindow: z.number().optional(),
});

const line = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('system'),
    subtype: z.string().optional(),
    model: z.string().optional(),
    session_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('assistant'),
    message: z.object({
      id: z.string().optional(),
      model: z.string().optional(),
      content: z.array(block),
      usage: messageUsage.optional(),
    }),
    // Ответ субагента: в его отдельном контексте, пик основного контекста по нему не считается
    parent_tool_use_id: z.string().nullable().optional(),
    // Ответ, подменённый ошибкой API: rate_limit — лимит подписки
    error: z.string().optional(),
  }),
  // Состояние лимита подписки: rejected — сессия упёрлась в лимит, resetsAt — сброс в секундах эпохи
  z.object({
    type: z.literal('rate_limit_event'),
    rate_limit_info: z.object({
      status: z.string(),
      resetsAt: z.number().optional(),
      rateLimitType: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal('user'),
    message: z.object({ content: z.union([z.string(), z.array(block)]) }),
  }),
  z.object({
    type: z.literal('result'),
    subtype: z.string().optional(),
    result: z.string().optional(),
    is_error: z.boolean().optional(),
    total_cost_usd: z.number().optional(),
    num_turns: z.number().optional(),
    modelUsage: z.record(modelUsageEntry).optional(),
  }),
  // Вывод stderr CLI пишется в тот же лог отдельными строками
  z.object({ type: z.literal('stderr'), text: z.string() }),
]);

export interface ParsedUsage {
  costUsd: number | null;
  turns: number | null;
}

type Draft = Omit<AgentEvent, 'seq' | 'at'>;

function draft(
  kind: AgentEventKind,
  text: string,
  tool: string | null = null,
  isError = false,
): Draft {
  return { kind, text, tool, isError };
}

// Короткая подпись вызова инструмента: команда, путь или шаблон поиска
function describeToolInput(input: unknown): string {
  const record = z.record(z.unknown()).safeParse(input);
  if (!record.success) return '';
  for (const key of [
    'command',
    'file_path',
    'path',
    'pattern',
    'url',
    'query',
    'description',
    'prompt',
  ]) {
    const value = record.data[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
}

function resultText(content: z.infer<typeof toolResultBlock>['content']): string {
  if (content === undefined) return '';
  if (typeof content === 'string') return content;
  return content.map(part => part.text ?? '').join('\n');
}

export class ClaudeStreamParser {
  private buffer = '';
  private seq = 0;
  public readonly usage: ParsedUsage = { costUsd: null, turns: null };
  public finished = false;
  public sessionId: string | null = null;
  public limit: AgentLimitSignal | null = null;
  public readonly errors: string[] = [];
  public answer: string | null = null;
  // Расход по запросам: один запрос приходит несколькими строками (по блоку), считается по id сообщения
  private readonly requests = new Set<string>();
  private readonly streamed = new Map<string, ModelUsage>();
  private reported: ModelUsage[] | null = null;
  private peakContext: number | null = null;
  private contextWindow: number | null = null;

  // Итог сессии по моделям, если CLI его прислал; иначе сумма по запросам из потока
  public get tokens(): SessionTokens | null {
    const models = this.reported ?? [...this.streamed.values()];
    if (models.length === 0 && this.requests.size === 0) return null;
    return {
      models,
      peakContext: this.peakContext,
      contextWindow: this.contextWindow,
      requests: this.requests.size,
    };
  }

  private countRequest(entry: {
    message: { id?: string; model?: string; usage?: z.infer<typeof messageUsage> };
    parent_tool_use_id?: string | null;
  }): void {
    const { id, model, usage } = entry.message;
    if (!id || !usage || this.requests.has(id)) return;
    this.requests.add(id);
    const name = model ?? t('journal:agent.unknownModel');
    const current = this.streamed.get(name) ?? {
      model: name,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsd: null,
    };
    this.streamed.set(name, {
      ...current,
      inputTokens: current.inputTokens + usage.input_tokens,
      outputTokens: current.outputTokens + usage.output_tokens,
      cacheReadTokens: current.cacheReadTokens + usage.cache_read_input_tokens,
      cacheWriteTokens: current.cacheWriteTokens + usage.cache_creation_input_tokens,
    });
    if (entry.parent_tool_use_id) return;
    const context =
      usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
    this.peakContext = Math.max(this.peakContext ?? 0, context);
  }

  private reportModels(modelUsage: Record<string, z.infer<typeof modelUsageEntry>>): void {
    const entries = Object.entries(modelUsage);
    if (entries.length === 0) return;
    this.reported = entries.map(([model, usage]) => ({
      model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      cacheReadTokens: usage.cacheReadInputTokens,
      cacheWriteTokens: usage.cacheCreationInputTokens,
      costUsd: usage.costUSD ?? null,
    }));
    // Окно основной модели: той, что дала больше всего ответа
    const main = entries.reduce((best, entry) =>
      entry[1].outputTokens > best[1].outputTokens ? entry : best,
    );
    this.contextWindow = main[1].contextWindow ?? null;
  }

  public constructor(private readonly emit: (event: AgentEvent) => void) {}

  public push(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline !== -1) {
      this.handleLine(this.buffer.slice(0, newline));
      this.buffer = this.buffer.slice(newline + 1);
      newline = this.buffer.indexOf('\n');
    }
  }

  public flush(): void {
    if (this.buffer.trim()) this.handleLine(this.buffer);
    this.buffer = '';
  }

  public pushStderr(chunk: string): void {
    const text = chunk.trim();
    if (text) this.publish(draft('stderr', text, null, true));
  }

  private publish(event: Draft): void {
    this.seq += 1;
    this.emit({ ...event, seq: this.seq, at: new Date().toISOString() });
  }

  private handleLine(raw: string): void {
    const text = raw.trim();
    if (!text) return;
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      // Не JSON: сообщение CLI до начала потока (ошибка запуска, лимит)
      this.errors.push(text);
      this.publish(draft('system', text));
      return;
    }
    const parsed = line.safeParse(json);
    if (!parsed.success) return;
    for (const event of this.toEvents(parsed.data)) this.publish(event);
  }

  private toEvents(entry: z.infer<typeof line>): Draft[] {
    switch (entry.type) {
      case 'system':
        if (entry.subtype === 'init' && entry.session_id) this.sessionId = entry.session_id;
        return entry.subtype === 'init'
          ? [
              draft(
                'system',
                entry.model
                  ? t('journal:agent.sessionStartedModel', { model: entry.model })
                  : t('journal:agent.sessionStarted'),
              ),
            ]
          : [];
      case 'rate_limit_event': {
        const info = entry.rate_limit_info;
        if (info.status !== 'rejected') return [];
        this.limit = {
          text: t('journal:agent.limitExhausted', {
            type: info.rateLimitType ?? t('journal:agent.limitSubscription'),
          }),
          resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000) : null,
        };
        return [
          draft(
            'system',
            t('journal:agent.limitEvent', {
              type: info.rateLimitType ?? t('journal:agent.limitEventExhausted'),
            }),
            null,
            true,
          ),
        ];
      }
      case 'assistant':
        this.countRequest(entry);
        if (entry.error === 'rate_limit' && this.limit === null)
          this.limit = { text: t('journal:agent.limitPlain'), resetsAt: null };
        return entry.message.content.flatMap((part): Draft[] => {
          const text = textBlock.safeParse(part);
          if (text.success)
            return text.data.text.trim() ? [draft('text', text.data.text.trim())] : [];
          const tool = toolUseBlock.safeParse(part);
          if (tool.success)
            return [draft('tool', describeToolInput(tool.data.input), tool.data.name)];
          return [];
        });
      case 'user': {
        if (typeof entry.message.content === 'string') return [];
        return entry.message.content.flatMap((part): Draft[] => {
          const result = toolResultBlock.safeParse(part);
          if (!result.success) return [];
          return [
            draft(
              'tool-result',
              resultText(result.data.content),
              null,
              result.data.is_error ?? false,
            ),
          ];
        });
      }
      case 'result':
        this.finished = true;
        this.usage.costUsd = entry.total_cost_usd ?? null;
        this.usage.turns = entry.num_turns ?? null;
        if (entry.modelUsage) this.reportModels(entry.modelUsage);
        if (entry.is_error) this.errors.push(entry.result ?? entry.subtype ?? '');
        else if (entry.result?.trim()) this.answer = entry.result.trim();
        return [
          draft('result', entry.result ?? entry.subtype ?? '', null, entry.is_error ?? false),
        ];
      case 'stderr':
        if (entry.text.trim()) this.errors.push(entry.text.trim());
        return entry.text.trim() ? [draft('stderr', entry.text.trim(), null, true)] : [];
    }
  }
}

// Сырой поток Claude: так писались логи итераций до общего формата событий
export function parseClaudeStream(content: string): AgentEvent[] {
  const events: AgentEvent[] = [];
  const parser = new ClaudeStreamParser(event => events.push(event));
  parser.push(content);
  parser.flush();
  return events;
}
