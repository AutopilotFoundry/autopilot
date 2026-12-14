import { z } from 'zod';

import type { AgentEvent, AgentEventKind } from '@shared/loop';

import type { AgentLimitSignal } from '../../../application/ports/agent-runner.port';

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

const line = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('system'),
    subtype: z.string().optional(),
    model: z.string().optional(),
    session_id: z.string().optional(),
  }),
  z.object({
    type: z.literal('assistant'),
    message: z.object({ content: z.array(block) }),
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
  }),
  // Вывод stderr CLI пишется в тот же лог отдельными строками
  z.object({ type: z.literal('stderr'), text: z.string() }),
]);

export interface ParsedUsage {
  costUsd: number | null;
  turns: number | null;
}

type Draft = Omit<AgentEvent, 'seq' | 'at'>;

const MAX_TEXT = 4000;

function clip(text: string): string {
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

function draft(
  kind: AgentEventKind,
  text: string,
  tool: string | null = null,
  isError = false,
): Draft {
  return { kind, text: clip(text), tool, isError };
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
          ? [draft('system', `Сессия начата${entry.model ? `: ${entry.model}` : ''}`)]
          : [];
      case 'rate_limit_event': {
        const info = entry.rate_limit_info;
        if (info.status !== 'rejected') return [];
        this.limit = {
          text: `лимит ${info.rateLimitType ?? 'подписки'} исчерпан`,
          resetsAt: info.resetsAt ? new Date(info.resetsAt * 1000) : null,
        };
        return [draft('system', `Лимит подписки: ${info.rateLimitType ?? 'исчерпан'}`, null, true)];
      }
      case 'assistant':
        if (entry.error === 'rate_limit' && this.limit === null)
          this.limit = { text: 'лимит подписки исчерпан', resetsAt: null };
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
