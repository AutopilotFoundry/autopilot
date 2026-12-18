import { z } from 'zod';

import type {
  ApiChannel,
  ApiOutput,
  ApiResult,
  AppSettings,
  EnvironmentInfo,
  TelegramLink,
} from '@shared/api';
import { ASSIST_FIELDS, ASSIST_MODES, assistChoiceSchema } from '@shared/assist';
import { AUTOPILOT_LINK_NAMES, AUTOPILOT_LINKS, SHARE_TARGETS, shareUrl } from '@shared/brand';
import { projectKindSchema, secretNameSchema } from '@shared/content';
import { issueWithPath } from '@shared/i18n';
import { LIBRARY_KINDS, libraryFileSchema } from '@shared/library';
import {
  attachmentFileSchema,
  attachmentsText,
  ITERATION_OUTCOMES,
  loopFileKeySchema,
  MAX_NOTE_TEXT,
  MERGE_ACTIONS,
  noteScopeSchema,
  SLOT_ENVIRONMENT_ACTIONS,
  STEER_MODES,
  STOP_MODES,
  STOP_SOURCES,
} from '@shared/loop';
import { agentMediaRequestSchema } from '@shared/media';
import { MAX_SLOTS, projectConfigSchema, REVIEW_SCOPES } from '@shared/project-config';
import { PUBLICATION_ACTIONS } from '@shared/publish';
import { reportRangeSchema } from '@shared/report';
import { HUMAN_CHECK_ACTIONS } from '@shared/tasks';
import { agentTaskRequestSchema, TASK_PLACES, TASK_STATUSES, taskDraftSchema } from '@shared/tasks';
import { WORK_STYLES } from '@shared/work-style';

import type { BacklogFilesMigration, BacklogService } from '../../modules/backlog';
import type { AssistService, ChatService } from '../../modules/chat';
import type { IterationRepositoryPort } from '../../modules/iteration';
import type { AgentTaskGateway, LoopSupervisor } from '../../modules/loop';
import type { ReviewService } from '../../modules/loop';
import type { LibraryService, MediaService } from '../../modules/media';
import type { LoopFilesPort, ProjectService } from '../../modules/project';
import type { PublishService } from '../../modules/publish';
import type { InsightsService, ReportService } from '../../modules/report';
import type { SettingsRepository } from '../../modules/settings';
import type { UpdateChecker } from '../../platform/update/update-checker';
import { DomainError } from '../../shared/domain-error';
import { t } from '../../shared/i18n';

import type { IterationDiffQuery } from './iteration-diff.query';
import type { ProjectSummaryQuery } from './project-summary.query';

// Возможности окна, которые даёт Electron: диалоги, Finder и сведения об окружении
export interface DesktopActions {
  pickFolder(title: string): Promise<string | null>;
  saveImage(name: string, png: Buffer): Promise<string | null>;
  openPath(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  environment(): Promise<EnvironmentInfo>;
  probeAgent(command: string): Promise<string | null>;
  opencodeModels(): Promise<string[]>;
  checkBrowser(): Promise<{ connected: boolean; detail: string }>;
  applyTheme(theme: AppSettings['theme']): void;
  applyLocale(locale: AppSettings['locale']): void;
  toggleMini(): void;
  openDataFolder(): Promise<void>;
  sendDigestNow(): Promise<number>;
  telegramLink(): Promise<TelegramLink>;
}

export interface ApiRouterDeps {
  projects: ProjectService;
  summaries: ProjectSummaryQuery;
  files: LoopFilesPort;
  iterations: IterationRepositoryPort;
  loops: LoopSupervisor;
  backlog: BacklogService;
  backlogMigration: BacklogFilesMigration;
  taskGateway: AgentTaskGateway;
  settings: SettingsRepository;
  reports: ReportService;
  insights: InsightsService;
  review: ReviewService;
  chat: ChatService;
  assist: AssistService;
  media: MediaService;
  library: LibraryService;
  publish: PublishService;
  diffs: IterationDiffQuery;
  desktop: DesktopActions;
  updates: UpdateChecker;
}

// Синхронный обработчик отвечает сразу: вызов всё равно ждёт результат через await
type Handlers = { [C in ApiChannel]: (input: unknown) => ApiOutput<C> | Promise<ApiOutput<C>> };

const projectRef = z.object({ projectId: z.string().min(1) });
// Слот параллельной работы, к которому обращается человек; без него — единственный идущий
const slotSchema = z.number().int().min(1).max(MAX_SLOTS).optional();
// Подсказка ИИ работает с подключённым проектом или с черновиком мастера: папкой и конфигурацией
const assistTarget = z.union([
  projectRef,
  z.object({ rootDir: z.string().min(1), config: projectConfigSchema }),
]);
const assistBase = z.object({
  requestId: z.string().min(1).max(64),
  target: assistTarget,
  wish: z.string().max(4000).default(''),
  choice: assistChoiceSchema,
});

// Вызовы окна и CLI. Каждый вход проверяется схемой: окно — недоверенная сторона, как и любой клиент.
// Ошибка правил уходит человеку текстом, неожиданная — пишется в лог и уходит общим текстом
export class ApiRouter {
  private readonly handlers: Handlers;

  public constructor(private readonly deps: ApiRouterDeps) {
    this.handlers = {
      ...this.projectHandlers(),
      ...this.loopHandlers(),
      ...this.backlogHandlers(),
      ...this.historyHandlers(),
      ...this.reportHandlers(),
      ...this.appHandlers(),
    };
  }

  public async handle(channel: string, input: unknown): Promise<ApiResult<unknown>> {
    if (!isChannel(this.handlers, channel))
      return {
        ok: false,
        error: { code: 'unknown-channel', message: t('errors:unknownChannel', { channel }) },
      };
    return this.invoke(channel, input);
  }

  // Типизированный вызов для пультов внутри приложения (Telegram): те же обработчики и та же проверка входа
  public async invoke<C extends ApiChannel>(
    channel: C,
    input: unknown,
  ): Promise<ApiResult<ApiOutput<C>>> {
    try {
      return { ok: true, value: await this.handlers[channel](input) };
    } catch (error) {
      if (error instanceof DomainError)
        return { ok: false, error: { code: error.code, message: error.message } };
      if (error instanceof z.ZodError) {
        const issue = error.issues[0];
        return {
          ok: false,
          error: {
            code: 'invalid-input',
            message: issue ? issueWithPath(issue) : t('validation:invalid'),
          },
        };
      }
      console.error(`[api] ${channel}`, error);
      return {
        ok: false,
        error: {
          code: 'internal',
          message: error instanceof Error ? error.message : t('errors:internal'),
        },
      };
    }
  }

  private projectHandlers() {
    const { projects, summaries, backlog, backlogMigration } = this.deps;
    return {
      'projects.list': async () => summaries.list(),
      'projects.get': async (input: unknown) =>
        summaries.details(projectRef.parse(input).projectId),
      'projects.inspectFolder': async (input: unknown) =>
        projects.inspectFolder(z.object({ path: z.string().min(1) }).parse(input).path),
      'projects.createFolder': async (input: unknown) => {
        const parsed = z
          .object({ parent: z.string().min(1), name: z.string().trim().min(1).max(120) })
          .parse(input);
        return { path: await projects.createFolder(parsed.parent, parsed.name) };
      },
      'projects.initRepo': async (input: unknown) => {
        await projects.initRepo(z.object({ path: z.string().min(1) }).parse(input).path);
        return null;
      },
      'projects.defaultPrompts': (input: unknown) =>
        projects.defaultPrompts(z.object({ kind: projectKindSchema }).parse(input).kind),
      'projects.create': async (input: unknown) => {
        const parsed = z
          .object({
            rootDir: z.string().min(1),
            config: projectConfigSchema,
            prompt: z.string(),
            fixPrompt: z.string(),
            backlog: z.string(),
          })
          .parse(input);
        const project = await projects.create(parsed);
        await backlog.importMarkdown(project.id, parsed.backlog, 'bottom', 'human', now());
        return summaries.details(project.id);
      },
      'projects.attach': async (input: unknown) => {
        const project = await projects.attach(
          z.object({ rootDir: z.string().min(1) }).parse(input).rootDir,
        );
        // Проект прежней версии приносит бэклог файлами: он переезжает в базу
        await backlogMigration.run(project, now());
        return summaries.details(project.id);
      },
      'projects.updateConfig': async (input: unknown) => {
        const parsed = projectRef.extend({ config: projectConfigSchema }).parse(input);
        await projects.updateConfig(parsed.projectId, parsed.config);
        return summaries.details(parsed.projectId);
      },
      'projects.remove': async (input: unknown) => {
        const parsed = projectRef.extend({ purge: z.boolean().default(false) }).parse(input);
        await projects.remove(parsed.projectId, parsed.purge);
        return null;
      },
    };
  }

  private backlogHandlers() {
    const { backlog, projects, taskGateway } = this.deps;
    const itemRef = z.object({ itemId: z.string().min(1) });
    const subtaskRef = z.object({ subtaskId: z.string().min(1) });
    const patch = {
      title: z.string().trim().min(1).max(500).optional(),
      body: z.string().max(8000).optional(),
      tags: taskDraftSchema.shape.tags.optional(),
    };
    const drafts = z.array(taskDraftSchema).min(1).max(50);
    return {
      'backlog.open': async (input: unknown) => {
        const { projectId } = projectRef.parse(input);
        return backlog.open((await projects.get(projectId)).id);
      },
      'backlog.get': async (input: unknown) => backlog.get(itemRef.parse(input).itemId),
      'backlog.history': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            status: z.enum(['done', 'blocked']),
            limit: z.number().int().min(1).max(200),
            offset: z.number().int().min(0),
            query: z.string().max(200).default(''),
          })
          .parse(input);
        const project = await projects.get(parsed.projectId);
        return backlog.finished(
          project.id,
          parsed.status,
          parsed.limit,
          parsed.offset,
          parsed.query,
        );
      },
      'backlog.search': async (input: unknown) => {
        const parsed = projectRef.extend({ query: z.string().trim().min(1).max(200) }).parse(input);
        const project = await projects.get(parsed.projectId);
        const hits = await backlog.search(project.id, parsed.query, 50);
        return hits
          .map(
            hit =>
              `${hit.item ? `${hit.item} › ` : ''}${hit.title}${hit.note ? ` — ${hit.note}` : ''}`,
          )
          .join('\n');
      },
      'backlog.add': async (input: unknown) => {
        const parsed = projectRef
          .extend({ tasks: drafts, place: z.enum(TASK_PLACES) })
          .parse(input);
        const project = await projects.get(parsed.projectId);
        return backlog.add(project.id, parsed.tasks, parsed.place, 'human', null, now());
      },
      'backlog.import': async (input: unknown) => {
        const parsed = projectRef
          .extend({ markdown: z.string().max(200_000), place: z.enum(TASK_PLACES) })
          .parse(input);
        const project = await projects.get(parsed.projectId);
        return backlog.importMarkdown(project.id, parsed.markdown, parsed.place, 'human', now());
      },
      'backlog.update': async (input: unknown) => {
        const parsed = itemRef.extend(patch).parse(input);
        return backlog.update(parsed.itemId, {
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.body !== undefined ? { body: parsed.body } : {}),
          ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
        });
      },
      'backlog.remove': async (input: unknown) => {
        await backlog.remove(itemRef.parse(input).itemId);
        return null;
      },
      'backlog.move': async (input: unknown) => {
        const parsed = itemRef.extend({ index: z.number().int().min(0) }).parse(input);
        await backlog.move(parsed.itemId, parsed.index);
        return null;
      },
      'backlog.setAfter': async (input: unknown) => {
        const parsed = itemRef.extend({ after: z.array(z.string().min(1)).max(10) }).parse(input);
        await backlog.setAfter(parsed.itemId, parsed.after);
        return null;
      },
      'backlog.holders': (input: unknown) => backlog.holders(projectRef.parse(input).projectId),
      'backlog.awaitingCheck': (input: unknown) =>
        backlog.awaitingCheck(projectRef.parse(input).projectId),
      'backlog.redoSubtask': async (input: unknown) => {
        await backlog.redoSubtask(
          z.object({ subtaskId: z.string().min(1) }).parse(input).subtaskId,
        );
        return null;
      },
      'backlog.restart': async (input: unknown) => {
        await backlog.restart(itemRef.parse(input).itemId);
        return null;
      },
      'backlog.reopen': async (input: unknown) => {
        await backlog.reopen(itemRef.parse(input).itemId);
        return null;
      },
      'backlog.block': async (input: unknown) => {
        const parsed = itemRef.extend({ reason: z.string().trim().min(1).max(2000) }).parse(input);
        await backlog.finish(parsed.itemId, 'blocked', parsed.reason, null, now());
        return null;
      },
      'backlog.close': async (input: unknown) => {
        await backlog.finish(
          itemRef.parse(input).itemId,
          'done',
          t('journal:review.marked'),
          null,
          now(),
        );
        return null;
      },
      'backlog.resetSpec': async (input: unknown) => {
        await backlog.resetSpec(itemRef.parse(input).itemId);
        return null;
      },
      'backlog.addSubtasks': async (input: unknown) => {
        const parsed = itemRef.extend({ tasks: drafts }).parse(input);
        await backlog.addSubtasks(parsed.itemId, parsed.tasks, null, 'human', null, now());
        return null;
      },
      'backlog.updateSubtask': async (input: unknown) => {
        const parsed = subtaskRef.extend(patch).parse(input);
        await backlog.updateSubtask(parsed.subtaskId, {
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.body !== undefined ? { body: parsed.body } : {}),
          ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
        });
        return null;
      },
      'backlog.subtaskStatus': async (input: unknown) => {
        const parsed = subtaskRef.extend({ status: z.enum(TASK_STATUSES) }).parse(input);
        await backlog.setSubtaskStatus(parsed.subtaskId, parsed.status, null, null, now());
        return null;
      },
      'backlog.removeSubtask': async (input: unknown) => {
        await backlog.removeSubtask(subtaskRef.parse(input).subtaskId);
        return null;
      },
      'agent.task': async (input: unknown) =>
        taskGateway.handle(agentTaskRequestSchema.parse(input)),
      'agent.media': async (input: unknown) =>
        this.deps.media.handle(agentMediaRequestSchema.parse(input)),
      'media.assets': async (input: unknown) =>
        this.deps.media.list(projectRef.parse(input).projectId, null),
      'library.save': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            kind: z.enum(LIBRARY_KINDS),
            name: z.string().trim().min(1).max(200),
            data: z.string().min(1),
          })
          .parse(input);
        const file = await this.deps.library.save(
          parsed.projectId,
          parsed.kind,
          parsed.name,
          Buffer.from(parsed.data, 'base64'),
        );
        return { file };
      },
      'library.remove': async (input: unknown) => {
        const parsed = projectRef.extend({ file: libraryFileSchema }).parse(input);
        await this.deps.library.remove(parsed.projectId, parsed.file);
        return null;
      },
      'library.preview': async (input: unknown) => {
        const parsed = projectRef.extend({ file: libraryFileSchema }).parse(input);
        return { dataUrl: await this.deps.library.preview(parsed.projectId, parsed.file) };
      },
      'library.files': async (input: unknown) =>
        this.deps.library.files(projectRef.parse(input).projectId),
      'publish.list': async (input: unknown) =>
        this.deps.publish.list(projectRef.parse(input).projectId),
      // Ссылка на вышедший ролик берётся из базы, а не из окна: окно не открывает произвольные адреса
      'publish.open': async (input: unknown) => {
        const parsed = projectRef.extend({ id: z.string().min(1) }).parse(input);
        const url = await this.deps.publish.url(parsed.projectId, parsed.id);
        if (url) await this.deps.desktop.openExternal(url);
        return null;
      },
      'publish.action': async (input: unknown) => {
        const parsed = projectRef
          .extend({ id: z.string().min(1), action: z.enum(PUBLICATION_ACTIONS) })
          .parse(input);
        await this.deps.publish.act(parsed.projectId, parsed.id, parsed.action);
        return null;
      },
    };
  }

  private loopHandlers() {
    const { loops, files, projects } = this.deps;
    return {
      'loop.start': async (input: unknown) => {
        const parsed = projectRef.extend({ allowDirty: z.boolean().default(false) }).parse(input);
        return loops.start(parsed.projectId, parsed.allowDirty);
      },
      'loop.stop': (input: unknown) => {
        const parsed = projectRef
          .extend({ mode: z.enum(STOP_MODES), source: z.enum(STOP_SOURCES).default('window') })
          .parse(input);
        return loops.stop(parsed.projectId, parsed.mode, parsed.source);
      },
      'loop.cancelStop': (input: unknown) => loops.cancelStop(projectRef.parse(input).projectId),
      'loop.skipPause': (input: unknown) => loops.skipPause(projectRef.parse(input).projectId),
      'loop.planOnce': async (input: unknown) => {
        const parsed = projectRef.extend({ allowDirty: z.boolean().default(false) }).parse(input);
        return loops.planOnce(parsed.projectId, parsed.allowDirty);
      },
      'loop.reviewOnce': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            allowDirty: z.boolean().default(false),
            scope: z.enum(REVIEW_SCOPES).default('new'),
          })
          .parse(input);
        return loops.reviewOnce(parsed.projectId, parsed.allowDirty, parsed.scope);
      },
      'loop.abortIteration': (input: unknown) => {
        const parsed = projectRef.extend({ slot: slotSchema }).parse(input);
        return loops.abortIteration(parsed.projectId, parsed.slot ?? null);
      },
      'loop.slotPause': (input: unknown) => {
        const parsed = projectRef
          .extend({ slot: z.number().int().min(1).max(MAX_SLOTS), paused: z.boolean() })
          .parse(input);
        return loops.setSlotPaused(parsed.projectId, parsed.slot, parsed.paused);
      },
      'loop.environments': (input: unknown) =>
        loops.environments(projectRef.parse(input).projectId),
      'loop.environmentAction': (input: unknown) => {
        const parsed = projectRef
          .extend({
            slot: z.number().int().min(1).max(MAX_SLOTS),
            action: z.enum(SLOT_ENVIRONMENT_ACTIONS),
          })
          .parse(input);
        return loops.environmentAction(parsed.projectId, parsed.slot, parsed.action);
      },
      'loop.merges': (input: unknown) => loops.merges(projectRef.parse(input).projectId),
      'loop.mergeAction': (input: unknown) => {
        const parsed = projectRef
          .extend({ itemId: z.string().min(1), action: z.enum(MERGE_ACTIONS) })
          .parse(input);
        return loops.mergeAction(parsed.projectId, parsed.itemId, parsed.action);
      },
      // Решение по проверке задачи идёт через цикл: вернуть нельзя, пока её ветка сливается
      'backlog.resolveCheck': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            itemId: z.string().min(1),
            action: z.enum(HUMAN_CHECK_ACTIONS),
            comment: z.string().max(4000).default(''),
          })
          .parse(input);
        await loops.resolveCheck(parsed.projectId, parsed.itemId, parsed.action, parsed.comment);
        return null;
      },
      'loop.removeWorktrees': (input: unknown) =>
        loops.removeWorktrees(projectRef.parse(input).projectId),
      'loop.steer': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            text: z.string().trim().min(1).max(4000),
            mode: z.enum(STEER_MODES).default('continue'),
            attachments: z.array(attachmentFileSchema).max(20).default([]),
            slot: slotSchema,
          })
          .parse(input);
        const paths = await projects.attachmentPaths(parsed.projectId, parsed.attachments);
        return loops.steer(
          parsed.projectId,
          parsed.text + attachmentsText(paths),
          parsed.mode,
          parsed.slot ?? null,
        );
      },
      'loop.decideCheck': (input: unknown) => {
        const parsed = projectRef
          .extend({
            pass: z.boolean(),
            text: z.string().trim().max(4000).default(''),
            slot: slotSchema,
          })
          .parse(input);
        return loops.decideCheck(parsed.projectId, parsed.pass, parsed.text, parsed.slot ?? null);
      },
      'attachments.save': async (input: unknown) => {
        const parsed = projectRef
          .extend({ name: z.string().trim().min(1).max(200), data: z.string().min(1) })
          .parse(input);
        return projects.saveAttachment(
          parsed.projectId,
          parsed.name,
          Buffer.from(parsed.data, 'base64'),
        );
      },
      'attachments.read': async (input: unknown) => {
        const parsed = projectRef.extend({ file: attachmentFileSchema }).parse(input);
        const data = await projects.readAttachment(parsed.projectId, parsed.file);
        return { dataUrl: `data:${mimeOf(parsed.file)};base64,${data.toString('base64')}` };
      },
      'notes.list': async (input: unknown) => projects.listNotes(projectRef.parse(input).projectId),
      'notes.add': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            text: z.string().trim().min(1).max(MAX_NOTE_TEXT),
            scope: noteScopeSchema,
            attachments: z.array(attachmentFileSchema).max(20).default([]),
          })
          .parse(input);
        return projects.addNote(parsed.projectId, parsed.text, parsed.scope, parsed.attachments);
      },
      'notes.remove': async (input: unknown) => {
        const parsed = projectRef.extend({ noteId: z.string().min(1) }).parse(input);
        return projects.removeNote(parsed.projectId, parsed.noteId);
      },
      'loop.workingTree': async (input: unknown) =>
        loops.workingTree(projectRef.parse(input).projectId),
      'loop.discardDirty': async (input: unknown) =>
        loops.stashDirty(projectRef.parse(input).projectId),
      'loop.log': async (input: unknown) => {
        const parsed = projectRef.extend({ limit: z.number().int().min(1).max(5000) }).parse(input);
        return files.readLog(await projects.get(parsed.projectId), parsed.limit);
      },
    };
  }

  private historyHandlers() {
    const { iterations, files, projects } = this.deps;
    return {
      'iterations.list': async (input: unknown) => {
        const parsed = projectRef
          .extend({ limit: z.number().int().min(1).max(500), before: z.number().int().nullable() })
          .parse(input);
        return iterations.list(parsed.projectId, parsed.limit, parsed.before);
      },
      'iterations.page': async (input: unknown) =>
        iterations.page(
          projectRef
            .extend({
              limit: z.number().int().min(1).max(200),
              offset: z.number().int().min(0),
              outcome: z.enum(ITERATION_OUTCOMES).nullable(),
              query: z.string().max(200),
            })
            .parse(input),
        ),
      'iterations.counts': async (input: unknown) =>
        iterations.counts(projectRef.parse(input).projectId),
      'iterations.events': async (input: unknown) => {
        const record = await iterations.findById(
          z.object({ iterationId: z.string().min(1) }).parse(input).iterationId,
        );
        if (!record) throw new DomainError('iteration-not-found', t('errors:iterationNotFound'));
        return files.readIterationEvents(await projects.get(record.projectId), record.number);
      },
      'iterations.stats': async (input: unknown) => {
        const parsed = projectRef
          .extend({ sinceHours: z.number().positive().nullable() })
          .parse(input);
        const since =
          parsed.sinceHours === null
            ? null
            : new Date(Date.now() - parsed.sinceHours * 3_600_000).toISOString();
        return iterations.stats(parsed.projectId, since);
      },
      'files.read': async (input: unknown) => {
        const parsed = projectRef.extend({ key: loopFileKeySchema }).parse(input);
        return projects.readFile(parsed.projectId, parsed.key);
      },
      'files.write': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            key: loopFileKeySchema,
            content: z.string(),
            baseMtimeMs: z.number().nullable(),
          })
          .parse(input);
        return {
          mtimeMs: await projects.writeFile(
            parsed.projectId,
            parsed.key,
            parsed.content,
            parsed.baseMtimeMs,
          ),
        };
      },
    };
  }

  private reportHandlers() {
    const { reports, diffs } = this.deps;
    const reportRef = projectRef.extend({ range: reportRangeSchema });
    return {
      'reports.build': async (input: unknown) => {
        const parsed = reportRef.parse(input);
        return reports.build(parsed.projectId, parsed.range);
      },
      'reports.summarize': async (input: unknown) => {
        const parsed = reportRef.parse(input);
        return reports.summarize(parsed.projectId, parsed.range);
      },
      'reports.markSeen': async (input: unknown) => {
        const parsed = projectRef.extend({ to: z.string().datetime() }).parse(input);
        await reports.markSeen(parsed.projectId, parsed.to);
        return null;
      },
      'iterations.diff': async (input: unknown) =>
        diffs.diff(z.object({ iterationId: z.string().min(1) }).parse(input).iterationId),
      'iterations.patch': async (input: unknown) => {
        const parsed = z
          .object({ iterationId: z.string().min(1), sha: z.string().regex(/^[0-9a-f]{7,64}$/) })
          .parse(input);
        return this.deps.review.patch(parsed.iterationId, parsed.sha);
      },
      'iterations.review': async (input: unknown) => {
        const parsed = z
          .object({
            iterationId: z.string().min(1),
            decision: z.enum(['accepted', 'changes', 'reverted', 'resume-failed']),
            comment: z.string().trim().max(2000).nullable(),
          })
          .parse(input);
        return this.deps.review.review(parsed.iterationId, parsed.decision, parsed.comment || null);
      },
      'assist.field': async (input: unknown) => {
        const parsed = assistBase
          .extend({
            field: z.enum(ASSIST_FIELDS),
            current: z.string().max(20_000),
          })
          .parse(input);
        return this.deps.assist.field(parsed);
      },
      'assist.setup': async (input: unknown) =>
        this.deps.assist.setup(
          assistBase
            .extend({ mode: z.enum(ASSIST_MODES), style: z.enum(WORK_STYLES) })
            .parse(input),
        ),
      'assist.environment': async (input: unknown) =>
        this.deps.assist.environment(assistBase.parse(input)),
      'assist.cancel': (input: unknown) => {
        this.deps.assist.cancel(z.object({ requestId: z.string().min(1) }).parse(input).requestId);
        return null;
      },
      'chat.state': async (input: unknown) =>
        this.deps.chat.state(projectRef.parse(input).projectId),
      'chat.send': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            text: z.string().max(20_000),
            attachments: z.array(z.string().min(1)).max(20).default([]),
          })
          .parse(input);
        return this.deps.chat.send(parsed.projectId, parsed.text, parsed.attachments);
      },
      'chat.stop': (input: unknown) => {
        this.deps.chat.stop(projectRef.parse(input).projectId);
        return null;
      },
      'chat.reset': async (input: unknown) =>
        this.deps.chat.reset(projectRef.parse(input).projectId),
      'chat.archives': async (input: unknown) =>
        this.deps.chat.archives(projectRef.parse(input).projectId),
      'chat.restore': async (input: unknown) => {
        const parsed = projectRef.extend({ archiveId: z.string().min(1).max(200) }).parse(input);
        return this.deps.chat.restore(parsed.projectId, parsed.archiveId);
      },
      'chat.resolve': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            messageId: z.string().min(1),
            index: z.number().int().min(0),
            action: z.enum(['apply', 'dismiss']),
          })
          .parse(input);
        return this.deps.chat.resolve(
          parsed.projectId,
          parsed.messageId,
          parsed.index,
          parsed.action,
        );
      },
      'files.stats': async (input: unknown) =>
        this.deps.insights.promptStats(projectRef.parse(input).projectId),
      'files.compact': async (input: unknown) => {
        const parsed = projectRef.extend({ key: z.enum(['decisions', 'analysis']) }).parse(input);
        return this.deps.insights.rotate(parsed.projectId, parsed.key);
      },
      'analytics.project': async (input: unknown) => {
        const parsed = projectRef.extend({ days: z.number().int().min(1).max(365) }).parse(input);
        return this.deps.insights.analytics(parsed.projectId, parsed.days);
      },
    };
  }

  private appHandlers() {
    const { settings, desktop, projects, updates } = this.deps;
    return {
      'app.settings': () => settings.get(),
      'app.updateSettings': async (input: unknown) => {
        const saved = await settings.save(input);
        desktop.applyTheme(saved.theme);
        desktop.applyLocale(saved.locale);
        return saved;
      },
      'app.environment': async () => desktop.environment(),
      'app.probeAgent': async (input: unknown) => ({
        version: await desktop.probeAgent(
          z.object({ command: z.string().trim().min(1).max(500) }).parse(input).command,
        ),
      }),
      'app.opencodeModels': async () => ({ models: await desktop.opencodeModels() }),
      'app.update': () => updates.get(),
      'app.checkUpdate': () => updates.check(),
      'app.openRelease': async () => {
        // Открывается только ссылка, которую собрала проверка, — не адрес из окна
        const { url } = updates.get();
        if (url) await desktop.openExternal(url);
        return null;
      },
      'app.openLink': async (input: unknown) => {
        const { link } = z.object({ link: z.enum(AUTOPILOT_LINK_NAMES) }).parse(input);
        await desktop.openExternal(AUTOPILOT_LINKS[link]);
        return null;
      },
      'app.share': async (input: unknown) => {
        const { target, text } = z
          .object({ target: z.enum(SHARE_TARGETS), text: z.string().max(1000) })
          .parse(input);
        await desktop.openExternal(shareUrl(target, text));
        return null;
      },
      'app.checkBrowser': async () => desktop.checkBrowser(),
      'app.setSecret': async (input: unknown) => {
        const parsed = z
          .object({ name: secretNameSchema, value: z.string().min(1).max(20_000).nullable() })
          .parse(input);
        return settings.setSecret(parsed.name, parsed.value);
      },
      'app.setTelegramToken': async (input: unknown) =>
        settings.setTelegramToken(
          z.object({ token: z.string().trim().min(20).max(200).nullable() }).parse(input).token,
        ),
      'app.sendDigestNow': async () => ({ sent: await desktop.sendDigestNow() }),
      'app.telegramLink': async () => desktop.telegramLink(),
      'app.telegramUnlink': async () => settings.setTelegramChat(null),
      'app.openDataFolder': async () => {
        await desktop.openDataFolder();
        return null;
      },
      'app.toggleMini': () => {
        desktop.toggleMini();
        return null;
      },
      // Картинка приходит base64 и пишется только туда, куда человек выбрал в системном диалоге
      'app.saveImage': async (input: unknown) => {
        const { name, png } = z
          .object({
            name: z
              .string()
              .regex(/^[\w .-]+\.png$/)
              .max(120),
            png: z.string().max(20_000_000),
          })
          .parse(input);
        return desktop.saveImage(name, Buffer.from(png, 'base64'));
      },
      'app.pickFolder': async (input: unknown) =>
        desktop.pickFolder(z.object({ title: z.string() }).parse(input).title),
      // Finder открывает только папки подключённых проектов: окно не может открыть произвольный путь
      'app.openPath': async (input: unknown) => {
        const { path } = z.object({ path: z.string().min(1) }).parse(input);
        const owners = await projects.list();
        if (!owners.some(project => project.contains(path))) {
          throw new DomainError('path-forbidden', t('errors:pathForbidden'));
        }
        await desktop.openPath(path);
        return null;
      },
    };
  }
}

function isChannel(handlers: Handlers, channel: string): channel is ApiChannel {
  return Object.hasOwn(handlers, channel);
}

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  json: 'application/json',
};

function mimeOf(file: string): string {
  return MIME[file.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

function now(): string {
  return new Date().toISOString();
}
