import { createWriteStream } from 'node:fs';
import type { WriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { z } from 'zod';

import type { AgentEvent } from '@shared/loop';

import { parseClaudeStream } from './claude/claude-stream.parser';

const eventSchema = z.object({
  seq: z.number(),
  at: z.string(),
  kind: z.enum(['text', 'tool', 'tool-result', 'system', 'result', 'stderr', 'loop']),
  text: z.string(),
  tool: z.string().nullable(),
  isError: z.boolean(),
});

// Лог сессии агента — разобранные события по строке JSON, одинаковые для любого агента
export class AgentLogWriter {
  private constructor(private readonly stream: WriteStream) {}

  public static async open(path: string): Promise<AgentLogWriter> {
    await mkdir(dirname(path), { recursive: true });
    return new AgentLogWriter(createWriteStream(path, { flags: 'a' }));
  }

  public write(event: AgentEvent): void {
    this.stream.write(`${JSON.stringify(event)}\n`);
  }

  public close(): Promise<void> {
    return new Promise((resolve) => this.stream.end(() => resolve()));
  }
}

// Чтение лога сессии. Строки общего формата берутся как есть; лог из сырого потока Claude
// (так писались итерации до поддержки разных агентов) разбирается его разборщиком
export function readAgentLog(content: string): AgentEvent[] {
  const events: AgentEvent[] = [];
  const legacy: string[] = [];
  for (const line of content.split('\n')) {
    if (!line.trim()) continue;
    const parsed = eventSchema.safeParse(safeJson(line));
    if (parsed.success) events.push(parsed.data);
    else legacy.push(line);
  }
  return legacy.length > 0 && events.length === 0 ? parseClaudeStream(legacy.join('\n')) : events;
}

function safeJson(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
