import { z } from 'zod';

import type {
  ApiChannel,
  ApiOutput,
  ApiResult,
  AppSettings,
  EnvironmentInfo,
  TelegramLink,
} from '@shared/api';
import { ASSIST_FIELDS, assistChoiceSchema } from '@shared/assist';
import {
  attachmentFileSchema,
  attachmentsText,
  ITERATION_OUTCOMES,
  loopFileKeySchema,
  MAX_NOTE_TEXT,
  noteScopeSchema,
  STEER_MODES,
  STOP_MODES,
} from '@shared/loop';
import { projectConfigSchema, REVIEW_SCOPES } from '@shared/project-config';
import { reportRangeSchema } from '@shared/report';

import type { AssistService, ChatService } from '../../modules/chat';
import type { IterationRepositoryPort } from '../../modules/iteration';
import type { LegacyImportModule } from '../../modules/legacy-import';
import type { LoopSupervisor } from '../../modules/loop';
import type { ReviewService } from '../../modules/loop';
import type { LoopFilesPort, ProjectService } from '../../modules/project';
import type { InsightsService, ReportService } from '../../modules/report';
import type { SettingsRepository } from '../../modules/settings';
import type { UpdateChecker } from '../../platform/update/update-checker';
import { DomainError } from '../../shared/domain-error';

import type { IterationDiffQuery } from './iteration-diff.query';
import type { ProjectSummaryQuery } from './project-summary.query';

// Возможности окна, которые даёт Electron: диалоги, Finder и сведения об окружении
export interface DesktopActions {
  pickFolder(title: string): Promise<string | null>;
  openPath(path: string): Promise<void>;
  openExternal(url: string): Promise<void>;
  environment(): Promise<EnvironmentInfo>;
  probeAgent(command: string): Promise<string | null>;
  checkBrowser(): Promise<{ connected: boolean; detail: string }>;
  applyTheme(theme: AppSettings['theme']): void;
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
  legacy: LegacyImportModule;
  settings: SettingsRepository;
  reports: ReportService;
  insights: InsightsService;
  review: ReviewService;
  chat: ChatService;
  assist: AssistService;
  diffs: IterationDiffQuery;
  desktop: DesktopActions;
  updates: UpdateChecker;
}

// Синхронный обработчик отвечает сразу: вызов всё равно ждёт результат через await
type Handlers = { [C in ApiChannel]: (input: unknown) => ApiOutput<C> | Promise<ApiOutput<C>> };

const projectRef = z.object({ projectId: z.string().min(1) });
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
const legacyPaths = z.object({ sourceDir: z.string().min(1), rootDir: z.string().min(1) });

// Вызовы окна и CLI. Каждый вход проверяется схемой: окно — недоверенная сторона, как и любой клиент.
// Ошибка правил уходит человеку текстом, неожиданная — пишется в лог и уходит общим текстом
export class ApiRouter {
  private readonly handlers: Handlers;

  public constructor(private readonly deps: ApiRouterDeps) {
    this.handlers = {
      ...this.projectHandlers(),
      ...this.loopHandlers(),
      ...this.historyHandlers(),
      ...this.reportHandlers(),
      ...this.appHandlers(),
    };
  }

  public async handle(channel: string, input: unknown): Promise<ApiResult<unknown>> {
    if (!isChannel(this.handlers, channel))
      return { ok: false, error: { code: 'unknown-channel', message: `Нет вызова ${channel}` } };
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
            message: `${issue?.path.join('.') ?? ''}: ${issue?.message ?? ''}`,
          },
        };
      }
      console.error(`[api] ${channel}`, error);
      return {
        ok: false,
        error: {
          code: 'internal',
          message: error instanceof Error ? error.message : 'Внутренняя ошибка',
        },
      };
    }
  }

  private projectHandlers() {
    const { projects, summaries, legacy } = this.deps;
    return {
      'projects.list': async () => summaries.list(),
      'projects.get': async (input: unknown) =>
        summaries.details(projectRef.parse(input).projectId),
      'projects.inspectFolder': async (input: unknown) =>
        projects.inspectFolder(z.object({ path: z.string().min(1) }).parse(input).path),
      'projects.defaultPrompts': () => projects.defaultPrompts(),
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
        return summaries.details((await projects.create(parsed)).id);
      },
      'projects.attach': async (input: unknown) => {
        const project = await projects.attach(
          z.object({ rootDir: z.string().min(1) }).parse(input).rootDir,
        );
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
      'projects.previewLegacy': async (input: unknown) => {
        const parsed = legacyPaths.parse(input);
        return legacy.service.preview(parsed.sourceDir, parsed.rootDir);
      },
      'projects.importLegacy': async (input: unknown) => {
        const parsed = legacyPaths.parse(input);
        return summaries.details(
          (await legacy.service.import(parsed.sourceDir, parsed.rootDir)).id,
        );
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
        const parsed = projectRef.extend({ mode: z.enum(STOP_MODES) }).parse(input);
        return loops.stop(parsed.projectId, parsed.mode);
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
      'loop.abortIteration': (input: unknown) =>
        loops.abortIteration(projectRef.parse(input).projectId),
      'loop.steer': async (input: unknown) => {
        const parsed = projectRef
          .extend({
            text: z.string().trim().min(1).max(4000),
            mode: z.enum(STEER_MODES).default('continue'),
            attachments: z.array(attachmentFileSchema).max(20).default([]),
          })
          .parse(input);
        const paths = await projects.attachmentPaths(parsed.projectId, parsed.attachments);
        return loops.steer(parsed.projectId, parsed.text + attachmentsText(paths), parsed.mode);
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
        if (!record) throw new DomainError('iteration-not-found', 'Итерация не найдена');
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
      'assist.setup': async (input: unknown) => this.deps.assist.setup(assistBase.parse(input)),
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
        return saved;
      },
      'app.environment': async () => desktop.environment(),
      'app.probeAgent': async (input: unknown) => ({
        version: await desktop.probeAgent(
          z.object({ command: z.string().trim().min(1).max(500) }).parse(input).command,
        ),
      }),
      'app.update': () => updates.get(),
      'app.checkUpdate': () => updates.check(),
      'app.openRelease': async () => {
        // Открывается только ссылка, которую собрала проверка, — не адрес из окна
        const { url } = updates.get();
        if (url) await desktop.openExternal(url);
        return null;
      },
      'app.checkBrowser': async () => desktop.checkBrowser(),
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
      'app.pickFolder': async (input: unknown) =>
        desktop.pickFolder(z.object({ title: z.string() }).parse(input).title),
      // Finder открывает только папки подключённых проектов: окно не может открыть произвольный путь
      'app.openPath': async (input: unknown) => {
        const { path } = z.object({ path: z.string().min(1) }).parse(input);
        const owners = await projects.list();
        if (!owners.some(project => project.contains(path))) {
          throw new DomainError(
            'path-forbidden',
            'Открыть можно только папку подключённого проекта',
          );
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
