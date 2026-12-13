import { z } from 'zod';

import { parseBacklog } from '@shared/backlog';
import type { BacklogTask } from '@shared/backlog';
import type { BacklogReviewSettings } from '@shared/project-config';

export interface ReviewVerdict {
  task: BacklogTask;
  reason: string;
}

// Сколько хвоста blocked.md видит проверяющая модель: свежие отказы важнее старых, а промпт остаётся дешёвым
const BLOCKED_TAIL_CHARS = 8000;

const verdictsSchema = z.array(
  z.object({ n: z.number().int().min(1), ok: z.boolean(), reason: z.string().default('') }),
);

// Проверка новых задач бэклога дешёвой моделью: что сравнивать, как спросить и как применить ответ
export class BacklogReviewPolicy {
  // Новые открытые задачи: их заголовков не было среди открытых задач до итерации
  public newTasks(before: string, after: string): BacklogTask[] {
    const known = new Set(parseBacklog(before).map(task => task.title));
    return parseBacklog(after).filter(task => task.mark === 'open' && !known.has(task.title));
  }

  public prompt(
    tasks: BacklogTask[],
    settings: BacklogReviewSettings,
    focus: { allowed: string[]; banned: string[] },
    blocked: string,
  ): string {
    const rules: string[] = [];
    if (settings.checkFocus && focus.banned.length > 0) {
      rules.push(
        `Фокус проекта. Разрешены задачи видов:\n${focus.allowed.map(kind => `- ${kind}`).join('\n')}\nЗапрещены:\n${focus.banned.map(kind => `- ${kind}`).join('\n')}`,
      );
    }
    if (settings.checkBlocked && blocked.trim()) {
      rules.push(
        `Задачи, которые человек уже отклонил или отложил (blocked.md). Новая задача о том же — отказ:\n${blocked.slice(-BLOCKED_TAIL_CHARS)}`,
      );
    }
    if (settings.rules.trim()) rules.push(`Правила человека:\n${settings.rules.trim()}`);
    const list = tasks
      .map(
        (task, index) =>
          `${index + 1}. ${task.tags.map(tag => `[${tag}] `).join('')}${task.title}${task.body ? `\n   ${task.body.replaceAll('\n', '\n   ')}` : ''}`,
      )
      .join('\n');
    return `Ты проверяешь новые задачи, которые автономный агент дописал в бэклог проекта. Отклони задачу, только если она явно
нарушает правило ниже; в сомнении — пропусти.

${rules.join('\n\n')}

Новые задачи:
${list}

Ответь только JSON массивом без пояснений, по элементу на задачу: [{"n": номер, "ok": true|false, "reason": "причина отказа по-русски, коротко"}]`;
  }

  // Есть ли по чему проверять: без правил модель спрашивать незачем
  public hasRules(
    settings: BacklogReviewSettings,
    focusRestricted: boolean,
    blocked: string,
  ): boolean {
    return (
      (settings.checkFocus && focusRestricted) ||
      (settings.checkBlocked && blocked.trim().length > 0) ||
      settings.rules.trim().length > 0
    );
  }

  // Отказы из ответа модели; неразборчивый ответ — null, и задачи остаются как есть
  public parse(answer: string, tasks: BacklogTask[]): ReviewVerdict[] | null {
    const start = answer.indexOf('[');
    const end = answer.lastIndexOf(']');
    if (start === -1 || end <= start) return null;
    let json: unknown;
    try {
      json = JSON.parse(answer.slice(start, end + 1));
    } catch {
      return null;
    }
    const parsed = verdictsSchema.safeParse(json);
    if (!parsed.success) return null;
    return parsed.data.flatMap(verdict => {
      const task = tasks[verdict.n - 1];
      return !verdict.ok && task
        ? [{ task, reason: verdict.reason.trim() || 'нарушает правила проверки' }]
        : [];
    });
  }

  // Отклонённая задача становится «- [!]» с причиной: архивация цикла перенесёт её в blocked.md
  public reject(backlog: string, verdicts: ReviewVerdict[]): string {
    const lines = backlog.split('\n');
    for (const verdict of verdicts) {
      const line = lines[verdict.task.line];
      if (line === undefined || !/^- \[ \]/.test(line)) continue;
      lines[verdict.task.line] =
        `${line.replace('- [ ]', '- [!]')} (отклонено проверкой бэклога: ${verdict.reason})`;
    }
    return lines.join('\n');
  }
}
