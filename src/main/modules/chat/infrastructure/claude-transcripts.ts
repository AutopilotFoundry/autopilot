import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const usageLine = z.object({
  type: z.literal('assistant'),
  message: z.object({
    usage: z.object({
      input_tokens: z.number().default(0),
      cache_read_input_tokens: z.number().default(0),
      cache_creation_input_tokens: z.number().default(0),
    }),
  }),
});

// Стенограммы сессий Claude Code (~/.claude/projects/<папка>/<сессия>.jsonl): по ним виден настоящий контекст
// разговора, начатого до того, как Autopilot стал его запоминать. Папка зависит от рабочей папки сессии,
// поэтому сессия ищется по имени файла во всех
export class ClaudeTranscripts {
  public async lastContext(sessionId: string): Promise<number | null> {
    if (!/^[\w-]+$/.test(sessionId)) return null;
    const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
    const dirs = await readdir(root).catch(() => []);
    for (const dir of dirs) {
      const text = await readFile(join(root, dir, `${sessionId}.jsonl`), 'utf8').catch(() => null);
      if (text !== null) return this.context(text);
    }
    return null;
  }

  // Контекст последнего ответа: вход, прочитанное и записанное в кэш — столько сессия перечитает дальше
  private context(text: string): number | null {
    const lines = text.trimEnd().split('\n');
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const parsed = usageLine.safeParse(safeJson(lines[index] ?? ''));
      if (!parsed.success) continue;
      const usage = parsed.data.message.usage;
      return usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens;
    }
    return null;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
