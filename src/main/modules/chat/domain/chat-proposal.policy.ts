import { z } from 'zod';

import type { ChatProposal } from '@shared/chat';
import { MAX_NOTE_TEXT, NOTE_SCOPES } from '@shared/loop';
import { projectConfigSchema } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

// Предложения агента в ответе — блоки кода с особым языком. Всё остальное в ответе — просто текст разговора
// У блока задач после языка может стоять top: задачи встанут в начало бэклога
const BLOCK =
  /```(autopilot-task|autopilot-backlog|autopilot-config|autopilot-note)([^\n]*)\n([\s\S]*?)\n```/g;
const noteSchema = z.object({
  scope: z.enum(NOTE_SCOPES).default('next'),
  // Длиннее не сохранится: такой блок остаётся текстом ответа, а не кнопкой, которая потеряет указание
  text: z.string().trim().min(1).max(MAX_NOTE_TEXT),
});
// ТЗ задачи от собеседника-продакт-менеджера: пределы те же, что у требований цикла
const draftFields = {
  tags: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[\w-]+$/)
        .max(40),
    )
    .max(10)
    .default([]),
};
const taskSchema = z.object({
  title: z.string().trim().min(1).max(500),
  body: z.string().max(8000).default(''),
  ...draftFields,
  goal: z.string().trim().min(1).max(2000),
  requirements: z.array(z.string().trim().min(1).max(1000)).min(1).max(40),
  outOfScope: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  subtasks: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(300),
        details: z.string().max(4000).default(''),
      }),
    )
    .max(20)
    .default([]),
});
const patchSchema = z.record(z.unknown());
const MAX_CHANGE_TEXT = 120;

export class ChatProposalPolicy {
  // Текст для показа без блоков предложений и сами предложения; блок, который не разобрался, остаётся в тексте
  public extract(text: string): { text: string; proposals: ChatProposal[] } {
    const proposals: ChatProposal[] = [];
    const rest = text.replace(BLOCK, (whole, kind: string, info: string, body: string) => {
      const proposal = this.parse(kind, info.trim(), body);
      if (proposal === null) return whole;
      proposals.push(proposal);
      return '';
    });
    return { text: rest.replace(/\n{3,}/g, '\n\n').trim(), proposals };
  }

  // Правка конфигурации поверх текущей: объекты сливаются по ключам, массивы и значения заменяются целиком
  public applyConfig(config: ProjectConfig, patch: Record<string, unknown>): ProjectConfig {
    return projectConfigSchema.parse(this.merge(config, patch));
  }

  private parse(kind: string, info: string, body: string): ChatProposal | null {
    if (kind === 'autopilot-backlog') {
      const content = body.trim();
      return content
        ? {
            kind: 'backlog',
            content: `${content}\n`,
            place: info === 'top' ? 'top' : 'bottom',
            status: 'pending',
          }
        : null;
    }
    const json = safeJson(body);
    if (kind === 'autopilot-task') {
      const task = taskSchema.safeParse(json);
      if (!task.success) return null;
      return {
        kind: 'task',
        task: { title: task.data.title, body: task.data.body, tags: task.data.tags },
        goal: task.data.goal,
        requirements: task.data.requirements,
        outOfScope: task.data.outOfScope,
        subtasks: task.data.subtasks.map(subtask => ({
          title: subtask.title,
          body: subtask.details,
          tags: [],
        })),
        place: info === 'top' ? 'top' : 'bottom',
        status: 'pending',
      };
    }
    if (kind === 'autopilot-note') {
      const note = noteSchema.safeParse(json);
      return note.success
        ? { kind: 'note', scope: note.data.scope, text: note.data.text, status: 'pending' }
        : null;
    }
    const patch = patchSchema.safeParse(json);
    if (!patch.success) return null;
    return {
      kind: 'config',
      patch: patch.data,
      changes: this.changes(patch.data, ''),
      status: 'pending',
    };
  }

  private changes(patch: Record<string, unknown>, prefix: string): string[] {
    return Object.entries(patch).flatMap(([key, value]) => {
      const path = prefix ? `${prefix}.${key}` : key;
      const nested = patchSchema.safeParse(value);
      if (nested.success && !Array.isArray(value)) return this.changes(nested.data, path);
      const shown = JSON.stringify(value) ?? 'null';
      return [
        `${path} = ${shown.length > MAX_CHANGE_TEXT ? `${shown.slice(0, MAX_CHANGE_TEXT)}…` : shown}`,
      ];
    });
  }

  private merge(base: unknown, patch: unknown): unknown {
    const target = patchSchema.safeParse(base);
    const source = patchSchema.safeParse(patch);
    if (!target.success || !source.success || Array.isArray(base) || Array.isArray(patch))
      return patch;
    const result: Record<string, unknown> = { ...target.data };
    for (const [key, value] of Object.entries(source.data))
      result[key] = this.merge(result[key], value);
    return result;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
