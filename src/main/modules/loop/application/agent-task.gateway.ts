import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import type { NewTaskSource } from '@shared/project-config';
import { taskDraftSchema } from '@shared/tasks';
import type { AgentTaskRequest, TaskDraft } from '@shared/tasks';

import { DomainError } from '../../../shared/domain-error';
import type { BacklogService } from '../../backlog';
import type { AgentTaskViewPolicy } from '../domain/polices/agent-task-view.policy';

// Что сессии можно делать с бэклогом: work — над своей подзадачей, plan — заводить задачи от имени origin
// (агент или продакт-менеджер), read — только смотреть
export type TaskAccess =
  | { kind: 'work'; itemId: string; subtaskId: string }
  | { kind: 'plan'; origin: 'agent' | 'pm' }
  | { kind: 'read' };

interface Binding {
  projectId: string;
  // Итерация агента: её откат отменит то, что агент сделал с бэклогом
  iterationId: string;
  access: TaskAccess;
  // Кто ставит задачи в проекте: сессия над подзадачей заводит новые, только если агент
  author: NewTaskSource;
  now: () => string;
}

const MAX_NEW = 10;
const LIST_LIMIT = 30;
const SEARCH_LIMIT = 15;
const draftsSchema = z.array(taskDraftSchema).min(1).max(MAX_NEW);

// Команды бэклога агента (`autopilot task …` через сокет приложения). Сессия получает токен в окружении; токен
// живёт, пока идёт сессия, и разрешает только то, что положено её роли
export class AgentTaskGateway {
  private readonly bindings = new Map<string, Binding>();

  public constructor(
    private readonly backlog: BacklogService,
    private readonly view: AgentTaskViewPolicy,
  ) {}

  public open(binding: Binding): string {
    const token = randomBytes(24).toString('hex');
    this.bindings.set(token, binding);
    return token;
  }

  public close(token: string): void {
    this.bindings.delete(token);
  }

  public async handle(request: AgentTaskRequest): Promise<string> {
    const binding = this.bindings.get(request.token);
    if (!binding)
      throw new DomainError('task-token', 'Сессия цикла закончилась: команды бэклога недоступны');
    const text = request.text.trim();
    switch (request.command) {
      case 'show':
        return this.show(binding);
      case 'list':
        return this.backlog.outline(binding.projectId, LIST_LIMIT);
      case 'search':
        if (!text) throw new DomainError('task-input', 'Нужны слова для поиска');
        return this.view.hits(await this.backlog.search(binding.projectId, text, SEARCH_LIMIT));
      case 'done':
        return this.done(binding, text);
      case 'split':
        return this.split(binding, text);
      case 'block':
        return this.block(binding, text);
      case 'add':
        return this.add(binding, text);
    }
  }

  private async show(binding: Binding): Promise<string> {
    if (binding.access.kind !== 'work') return this.backlog.outline(binding.projectId, LIST_LIMIT);
    const { item, subtask } = await this.work(binding.access);
    return this.view.work(item, subtask, true);
  }

  private async done(binding: Binding, note: string): Promise<string> {
    const access = this.requireWork(binding);
    if (!note) throw new DomainError('task-input', 'Опиши коротко, что сделано: done "…"');
    const { item, subtask } = await this.work(access);
    if (subtask.status !== 'open') return 'Подзадача уже закрыта';
    await this.backlog.setSubtaskStatus(
      subtask.id,
      'done',
      note.slice(0, 2000),
      binding.iterationId,
      binding.now(),
    );
    const next = item.subtasks.find(entry => entry.status === 'open' && entry.id !== subtask.id);
    return next
      ? `Отмечено. Следующая подзадача — в следующей сессии: ${next.title}`
      : 'Отмечено. Это была последняя подзадача: задачу примет приёмка';
  }

  private async split(binding: Binding, text: string): Promise<string> {
    const access = this.requireWork(binding);
    const drafts = this.drafts(text);
    const { subtask } = await this.work(access);
    const added = await this.backlog.addSubtasks(
      access.itemId,
      drafts,
      subtask.id,
      'agent',
      binding.iterationId,
      binding.now(),
    );
    return `Добавлено подзадач: ${added.length}, сразу за текущей. Закоммить сделанное и отметь его через done`;
  }

  private async block(binding: Binding, reason: string): Promise<string> {
    const access = this.requireWork(binding);
    if (!reason) throw new DomainError('task-input', 'Опиши, почему задачу не сделать: block "…"');
    await this.backlog.finish(
      access.itemId,
      'blocked',
      reason.slice(0, 2000),
      binding.iterationId,
      binding.now(),
    );
    return 'Задача передана человеку. Заверши сессию';
  }

  private async add(binding: Binding, text: string): Promise<string> {
    const origin = this.addOrigin(binding);
    const items = await this.backlog.add(
      binding.projectId,
      this.drafts(text),
      'bottom',
      origin,
      binding.iterationId,
      binding.now(),
    );
    return `Добавлено задач в конец бэклога: ${items.length}`;
  }

  // От чьего имени сессия заводит задачи: планирование — от своего, работа над подзадачей — только если задачи ставит агент
  private addOrigin(binding: Binding): 'agent' | 'pm' {
    if (binding.access.kind === 'read')
      throw new DomainError('task-access', 'В этой сессии бэклог только для чтения');
    if (binding.access.kind === 'plan') return binding.access.origin;
    const refusal = this.view.addRefusal(binding.author);
    if (refusal !== null) throw new DomainError('task-access', refusal);
    return 'agent';
  }

  private requireWork(binding: Binding): Extract<TaskAccess, { kind: 'work' }> {
    if (binding.access.kind !== 'work')
      throw new DomainError('task-access', 'Эта команда — для сессии над подзадачей');
    return binding.access;
  }

  private async work(access: Extract<TaskAccess, { kind: 'work' }>) {
    const item = await this.backlog.require(access.itemId);
    const subtask = item.subtasks.find(entry => entry.id === access.subtaskId);
    if (!subtask) throw new DomainError('task-missing', 'Подзадача удалена человеком');
    return { item, subtask };
  }

  // JSON списком задач: [{"title":"…","body":"…","tags":[]}]; один объект тоже принимается
  private drafts(text: string): TaskDraft[] {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DomainError('task-input', 'Ожидается JSON: [{"title":"…","body":"…"}]');
    }
    const parsed = draftsSchema.safeParse(Array.isArray(json) ? json : [json]);
    if (!parsed.success)
      throw new DomainError(
        'task-input',
        `JSON задач не подходит: нужен список из 1–${MAX_NEW} объектов с title (body и tags необязательны)`,
      );
    return parsed.data;
  }
}
