import { z } from 'zod';

import type { ChatProposal } from '@shared/chat';
import { MAX_NOTE_TEXT, NOTE_SCOPES } from '@shared/loop';
import { projectConfigSchema } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';
import { findTaskByRef, shortTaskId, taskEditSchema } from '@shared/tasks';
import type { BacklogItemRecord, TaskEdit } from '@shared/tasks';

import { t } from '../../../shared/i18n';

// Предложения агента в ответе — блоки кода с особым языком. Всё остальное в ответе — просто текст разговора
// У блока задач после языка может стоять top: задачи встанут в начало бэклога
const BLOCK =
  /```(autopilot-task|autopilot-backlog|autopilot-edit|autopilot-config|autopilot-note)([^\n]*)\n([\s\S]*?)\n```/g;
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
  // Брать после открытых задач: короткий номер или точное название
  after: z.array(z.string().trim().min(1).max(500)).max(10).default([]),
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
const editSchema = z.object({ tasks: z.array(taskEditSchema).min(1).max(50) });
const patchSchema = z.record(z.unknown());
const MAX_CHANGE_TEXT = 120;

export class ChatProposalPolicy {
  // Текст для показа без блоков предложений и сами предложения; блок, который не разобрался, остаётся в тексте.
  // open — открытые задачи: по ним правки стоящих задач описываются названиями
  public extract(
    text: string,
    open: BacklogItemRecord[],
  ): { text: string; proposals: ChatProposal[] } {
    const proposals: ChatProposal[] = [];
    const rest = text.replace(BLOCK, (whole, kind: string, info: string, body: string) => {
      const proposal = this.parse(kind, info.trim(), body, open);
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

  private parse(
    kind: string,
    info: string,
    body: string,
    open: BacklogItemRecord[],
  ): ChatProposal | null {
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
        task: {
          title: task.data.title,
          body: task.data.body,
          tags: task.data.tags,
          ...(task.data.after.length > 0 ? { after: task.data.after } : {}),
        },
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
    if (kind === 'autopilot-edit') {
      const edit = editSchema.safeParse(json);
      return edit.success
        ? {
            kind: 'edit',
            edits: edit.data.tasks,
            changes: edit.data.tasks.map(entry => this.describe(entry, open)),
            status: 'pending',
          }
        : null;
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

  // Правка задачи строкой: «Название: после «…», одна, на место 2». Ссылка, которой нет среди открытых, остаётся
  // как написана: применение её отклонит
  private describe(edit: TaskEdit, open: BacklogItemRecord[]): string {
    const name = (ref: string): string => findTitle(ref, open) ?? ref;
    const parts: string[] = [];
    if (edit.remove) parts.push(t('chat:edit.remove'));
    if (edit.title !== undefined) parts.push(t('chat:edit.title', { title: edit.title }));
    if (edit.body !== undefined) parts.push(t('chat:edit.body'));
    if (edit.tags !== undefined)
      parts.push(t('chat:edit.tags', { tags: edit.tags.map(tag => `[${tag}]`).join(' ') || '—' }));
    if (edit.after !== undefined)
      parts.push(
        edit.after.length > 0
          ? t('chat:edit.after', { tasks: edit.after.map(ref => `«${name(ref)}»`).join(', ') })
          : t('chat:edit.noOrder'),
      );
    if (edit.solo !== undefined)
      parts.push(edit.solo ? t('chat:edit.solo') : t('chat:edit.parallel'));
    if (edit.position !== undefined)
      parts.push(t('chat:edit.position', { position: edit.position }));
    return `${name(edit.id)}: ${parts.join(', ') || t('chat:edit.nothing')}`;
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

// Название открытой задачи по ссылке так же, как её найдёт применение
function findTitle(ref: string, open: BacklogItemRecord[]): string | null {
  const found = findTaskByRef(ref, open);
  return found ? `${found.title} #${shortTaskId(found.id)}` : null;
}
