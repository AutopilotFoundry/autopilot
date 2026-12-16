import { z } from 'zod';

import type { AgentEvent, AgentEventKind } from '@shared/loop';

import { t } from '../../../../../shared/i18n';
import type { SessionTokens } from '../../../application/ports/agent-runner.port';
import type { AgentOutputParser } from '../cli-session';
import { LineBuffer } from '../cli-session';

// События `codex exec --json`: из потока берутся завершённые элементы и итог хода; остальное пропускается
const item = z.discriminatedUnion('type', [
  z.object({ type: z.literal('agent_message'), text: z.string() }),
  z.object({ type: z.literal('reasoning'), text: z.string() }),
  z.object({
    type: z.literal('command_execution'),
    command: z.string(),
    aggregated_output: z.string().optional(),
    exit_code: z.number().nullable().optional(),
  }),
  z.object({
    type: z.literal('file_change'),
    changes: z.array(z.object({ path: z.string(), kind: z.string() })),
  }),
  z.object({ type: z.literal('mcp_tool_call'), server: z.string(), tool: z.string() }),
  z.object({ type: z.literal('web_search'), query: z.string() }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);

const line = z.discriminatedUnion('type', [
  z.object({ type: z.literal('thread.started'), thread_id: z.string().optional() }),
  z.object({ type: z.literal('item.completed'), item: z.unknown() }),
  z.object({
    type: z.literal('turn.completed'),
    usage: z
      .object({
        input_tokens: z.number().default(0),
        cached_input_tokens: z.number().default(0),
        output_tokens: z.number().default(0),
      })
      .optional(),
  }),
  z.object({ type: z.literal('turn.failed'), error: z.object({ message: z.string() }) }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);

type Draft = Omit<AgentEvent, 'seq'>;

function draft(
  kind: AgentEventKind,
  text: string,
  tool: string | null = null,
  isError = false,
): Draft {
  return { at: new Date().toISOString(), kind, text, tool, isError };
}

export class CodexStreamParser implements AgentOutputParser {
  // Codex не сообщает стоимость; ходы считаются по завершённым ходам
  public readonly usage: { costUsd: number | null; turns: number | null } = {
    costUsd: null,
    turns: null,
  };
  // `codex exec` делает один ход: его завершение или отказ — итог сессии
  public finished = false;
  // Поток сессии: поправка продолжает его (`codex exec resume`) с тем же контекстом
  public sessionId: string | null = null;
  // Codex сообщает лимит текстом ошибки хода: его разбирает LimitPolicy по errors
  public readonly limit = null;
  public readonly errors: string[] = [];
  // Ответ хода — последнее сообщение агента
  public answer: string | null = null;
  // Codex сообщает токены за ход; модель — та, с которой цикл запустил сессию. Стоимость он не сообщает
  public tokens: SessionTokens | null = null;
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
      // Не JSON: сообщение CLI вне потока (ошибка запуска, лимит)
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
      case 'thread.started':
        if (entry.thread_id) this.sessionId = entry.thread_id;
        this.publish(draft('system', t('journal:agent.codexStarted')));
        return;
      case 'turn.completed':
        this.finished = true;
        this.usage.turns = (this.usage.turns ?? 0) + 1;
        if (entry.usage) this.countTurn(entry.usage);
        return;
      case 'turn.failed':
        this.finished = true;
        this.errors.push(entry.error.message);
        this.publish(draft('result', entry.error.message, null, true));
        return;
      case 'error':
        this.errors.push(entry.message);
        this.publish(draft('stderr', entry.message, null, true));
        return;
      case 'item.completed':
        this.handleItem(entry.item);
        return;
    }
  }

  private handleItem(raw: unknown): void {
    const parsed = item.safeParse(raw);
    if (!parsed.success) return;
    const entry = parsed.data;
    switch (entry.type) {
      case 'agent_message':
        if (entry.text.trim()) this.answer = entry.text.trim();
        this.publish(draft('text', entry.text));
        return;
      case 'reasoning':
        return;
      case 'command_execution':
        this.publish(draft('tool', entry.command, 'shell'));
        if (entry.aggregated_output)
          this.publish(
            draft('tool-result', entry.aggregated_output, null, (entry.exit_code ?? 0) !== 0),
          );
        return;
      case 'file_change':
        this.publish(
          draft(
            'tool',
            entry.changes.map(change => `${change.kind} ${change.path}`).join(', '),
            'edit',
          ),
        );
        return;
      case 'mcp_tool_call':
        this.publish(draft('tool', `${entry.server}.${entry.tool}`, 'mcp'));
        return;
      case 'web_search':
        this.publish(draft('tool', entry.query, 'search'));
        return;
      case 'error':
        this.publish(draft('stderr', entry.message, null, true));
        return;
    }
  }

  private publish(event: Draft): void {
    this.emit({ ...event, seq: 0 });
  }

  private countTurn(usage: {
    input_tokens: number;
    cached_input_tokens: number;
    output_tokens: number;
  }): void {
    const previous = this.tokens?.models[0];
    // input_tokens у Codex включает прочитанное из кэша: свежий вход — разница
    const fresh = Math.max(usage.input_tokens - usage.cached_input_tokens, 0);
    this.tokens = {
      models: [
        {
          model: this.model,
          inputTokens: (previous?.inputTokens ?? 0) + fresh,
          outputTokens: (previous?.outputTokens ?? 0) + usage.output_tokens,
          cacheReadTokens: (previous?.cacheReadTokens ?? 0) + usage.cached_input_tokens,
          cacheWriteTokens: 0,
          costUsd: null,
        },
      ],
      peakContext: Math.max(this.tokens?.peakContext ?? 0, usage.input_tokens),
      contextWindow: null,
      requests: (this.tokens?.requests ?? 0) + 1,
    };
  }
}
