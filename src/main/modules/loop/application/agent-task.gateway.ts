import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import type { NewTaskSource, PlanEditMode, ProjectConfig } from '@shared/project-config';
import { taskDraftSchema, taskEditSchema } from '@shared/tasks';
import type { AgentTaskRequest, TaskDraft } from '@shared/tasks';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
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
  // Что планирование может менять у стоящих задач
  planEdits: PlanEditMode;
  now: () => string;
  // Папка сессии (копия слота при параллельной работе) и конфиг на время сессии: для команды autopilot media
  workDir: string;
  libraryDir: string;
  config: ProjectConfig;
}

// Сессия по токену для других команд агента: генерации ассетов
export interface TokenSession {
  projectId: string;
  iterationId: string;
  itemId: string | null;
  workDir: string;
  libraryDir: string;
  config: ProjectConfig;
}

const MAX_NEW = 10;
const LIST_LIMIT = 30;
const SEARCH_LIMIT = 15;
const draftsSchema = z.array(taskDraftSchema).min(1).max(MAX_NEW);
const MAX_EDITS = 30;
const editsSchema = z.array(taskEditSchema).min(1).max(MAX_EDITS);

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

  public session(token: string): TokenSession | null {
    const binding = this.bindings.get(token);
    if (!binding) return null;
    return {
      projectId: binding.projectId,
      iterationId: binding.iterationId,
      itemId: binding.access.kind === 'work' ? binding.access.itemId : null,
      workDir: binding.workDir,
      libraryDir: binding.libraryDir,
      config: binding.config,
    };
  }

  public close(token: string): void {
    this.bindings.delete(token);
  }

  public async handle(request: AgentTaskRequest): Promise<string> {
    const binding = this.bindings.get(request.token);
    if (!binding) throw new DomainError('task-token', t('errors:taskToken'));
    const text = request.text.trim();
    switch (request.command) {
      case 'show':
        return this.show(binding);
      case 'list':
        return this.backlog.outline(binding.projectId, LIST_LIMIT, true);
      case 'search':
        if (!text) throw new DomainError('task-input', t('errors:taskSearchWords'));
        return this.view.hits(await this.backlog.search(binding.projectId, text, SEARCH_LIMIT));
      case 'done':
        return this.done(binding, text);
      case 'split':
        return this.split(binding, text);
      case 'block':
        return this.block(binding, text);
      case 'add':
        return this.add(binding, text);
      case 'edit':
        return this.edit(binding, text);
    }
  }

  private async show(binding: Binding): Promise<string> {
    if (binding.access.kind !== 'work')
      return this.backlog.outline(binding.projectId, LIST_LIMIT, true);
    const { item, subtask } = await this.work(binding.access);
    return this.view.work(item, subtask, true, await this.backlog.predecessors(item));
  }

  private async done(binding: Binding, note: string): Promise<string> {
    const access = this.requireWork(binding);
    if (!note) throw new DomainError('task-input', t('errors:taskDoneNote'));
    const { item, subtask } = await this.work(access);
    if (subtask.status !== 'open') return t('agent:gateway.subtaskClosed');
    await this.backlog.setSubtaskStatus(
      subtask.id,
      'done',
      note.slice(0, 2000),
      binding.iterationId,
      binding.now(),
    );
    const next = item.subtasks.find(entry => entry.status === 'open' && entry.id !== subtask.id);
    return next ? t('agent:gateway.doneNext', { title: next.title }) : t('agent:gateway.doneLast');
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
    return t('agent:gateway.split', { count: added.length });
  }

  private async block(binding: Binding, reason: string): Promise<string> {
    const access = this.requireWork(binding);
    if (!reason) throw new DomainError('task-input', t('errors:taskBlockReason'));
    await this.backlog.finish(
      access.itemId,
      'blocked',
      reason.slice(0, 2000),
      binding.iterationId,
      binding.now(),
    );
    return t('agent:gateway.blocked');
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
    return t('agent:gateway.added', {
      count: items.length,
      list: items.map(item => `- ${item.id} ${item.title}`).join('\n'),
    });
  }

  // Правка стоящих задач планированием в пределах настройки planEdits; откат итерации вернёт прежнее
  private async edit(binding: Binding, text: string): Promise<string> {
    if (binding.access.kind !== 'plan' || binding.planEdits === 'none')
      throw new DomainError('task-access', t('errors:taskEditDenied'));
    const edits = this.parseJson(
      text,
      editsSchema,
      t('errors:taskEditInvalid', { max: MAX_EDITS }),
    );
    if (edits.some(edit => edit.remove))
      throw new DomainError('task-access', t('errors:taskEditRemove'));
    if (
      binding.planEdits === 'order' &&
      edits.some(
        edit => edit.title !== undefined || edit.body !== undefined || edit.tags !== undefined,
      )
    )
      throw new DomainError('task-access', t('errors:taskEditOrderOnly'));
    await this.backlog.edit(binding.projectId, edits, binding.iterationId, binding.now());
    return t('agent:gateway.edited', { count: edits.length });
  }

  // От чьего имени сессия заводит задачи: планирование — от своего, работа над подзадачей — только если задачи ставит агент
  private addOrigin(binding: Binding): 'agent' | 'pm' {
    if (binding.access.kind === 'read')
      throw new DomainError('task-access', t('errors:taskReadOnly'));
    if (binding.access.kind === 'plan') return binding.access.origin;
    const refusal = this.view.addRefusal(binding.author);
    if (refusal !== null) throw new DomainError('task-access', refusal);
    return 'agent';
  }

  private requireWork(binding: Binding): Extract<TaskAccess, { kind: 'work' }> {
    if (binding.access.kind !== 'work')
      throw new DomainError('task-access', t('errors:taskWorkOnly'));
    return binding.access;
  }

  private async work(access: Extract<TaskAccess, { kind: 'work' }>) {
    const item = await this.backlog.require(access.itemId);
    const subtask = item.subtasks.find(entry => entry.id === access.subtaskId);
    if (!subtask) throw new DomainError('task-missing', t('errors:subtaskDeleted'));
    return { item, subtask };
  }

  // JSON списком задач: [{"title":"…","body":"…","tags":[]}]; один объект тоже принимается
  private drafts(text: string): TaskDraft[] {
    return this.parseJson(text, draftsSchema, t('errors:taskJsonInvalid', { max: MAX_NEW }));
  }

  // JSON списком по схеме; один объект — список из него. invalid — текст ошибки для агента
  private parseJson<T>(
    text: string,
    schema: z.ZodType<T[], z.ZodTypeDef, unknown>,
    invalid: string,
  ): T[] {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DomainError('task-input', t('errors:taskJsonExpected'));
    }
    const parsed = schema.safeParse(Array.isArray(json) ? json : [json]);
    if (!parsed.success) throw new DomainError('task-input', invalid);
    return parsed.data;
  }
}
