import { randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { CreateProjectInput, FolderInspection } from '@shared/api';
import type { ProjectKind } from '@shared/content';
import { attachmentRef, MAX_ATTACHMENT_BYTES, MAX_NOTE_TEXT } from '@shared/loop';
import type { AgentNote, LoopFileKey, NoteScope } from '@shared/loop';
import type { ProjectConfig } from '@shared/project-config';

import type { Trash } from '../../../platform/desktop/desktop';
import type { GitClient } from '../../../platform/git/git.client';
import { DomainError } from '../../../shared/domain-error';
import type { EventBus } from '../../../shared/event-bus';
import { t } from '../../../shared/i18n';
import type { ProjectConfigPolicy } from '../domain/project-config.policy';
import type { Project } from '../domain/project.entity';
import { DEFAULT_BACKLOG, defaultFixPrompt, defaultPrompt } from '../domain/prompt-templates';

import type { ConfigStorePort } from './ports/config-store.port';
import type { ContentScaffoldPort } from './ports/content-scaffold.port';
import type { FolderInspectorPort } from './ports/folder-inspector.port';
import type { LoopFileContent, LoopFilesPort } from './ports/loop-files.port';
import type { ProjectRepositoryPort } from './ports/project-repository.port';

// Цикл проекта может работать: пока он идёт, проект нельзя отключить
// Копии репозиториев параллельной работы удаляются вместе с проектом
export interface LoopActivity {
  isActive(projectId: string): boolean;
  removeWorktrees(projectId: string): Promise<number>;
}

// Проекты: подключение папок, конфигурация и файлы цикла
export class ProjectService {
  public constructor(
    private readonly projects: ProjectRepositoryPort,
    private readonly configs: ConfigStorePort,
    private readonly files: LoopFilesPort,
    private readonly inspector: FolderInspectorPort,
    private readonly policy: ProjectConfigPolicy,
    private readonly git: GitClient,
    private readonly bus: EventBus,
    private readonly loops: LoopActivity,
    private readonly trash: Trash,
    private readonly scaffold: ContentScaffoldPort,
  ) {}

  public list(): Promise<Project[]> {
    return this.projects.list();
  }

  public async get(projectId: string): Promise<Project> {
    const project = await this.projects.findById(projectId);
    if (!project) throw new DomainError('project-not-found', t('errors:projectNotFound'));
    return project;
  }

  public inspectFolder(path: string): Promise<FolderInspection> {
    return this.inspector.inspect(resolve(path));
  }

  public async createFolder(parent: string, name: string): Promise<string> {
    const root = resolve(parent);
    const info = await stat(root).catch(() => null);
    if (!info?.isDirectory())
      throw new DomainError('folder-missing', t('errors:folderMissing', { path: root }));
    if (!/^[^/\\:*?"<>|]+$/.test(name) || name === '.' || name === '..')
      throw new DomainError('folder-name', t('errors:folderName'));
    const path = join(root, name);
    if (await stat(path).catch(() => null))
      throw new DomainError('folder-exists', t('errors:folderExists', { path }));
    await mkdir(path);
    return path;
  }

  // Папка без git становится репозиторием прямо из мастера: проекту кода нужны ветки и коммиты
  public async initRepo(path: string): Promise<void> {
    const root = resolve(path);
    const info = await stat(root).catch(() => null);
    if (!info?.isDirectory())
      throw new DomainError('folder-missing', t('errors:folderMissing', { path: root }));
    if (await this.git.isRepo(root)) return;
    await this.git.initEmpty(root, t('wizard:initCommit'));
  }

  public defaultPrompts(kind: ProjectKind): { prompt: string; fixPrompt: string; backlog: string } {
    return {
      prompt: defaultPrompt(kind),
      fixPrompt: defaultFixPrompt(kind),
      backlog: DEFAULT_BACKLOG,
    };
  }

  public async create(input: CreateProjectInput): Promise<Project> {
    const rootDir = resolve(input.rootDir);
    await this.assertFreeFolder(rootDir);
    if (await this.configs.exists(rootDir)) {
      throw new DomainError('config-exists', t('errors:configExists'));
    }
    const config = this.policy.parse(input.config);
    // Видео-проект получает шаблон и репозиторий до записи конфига: папка цикла не попадает в первый коммит
    if (config.kind === 'content' && config.content)
      await this.scaffold.prepare(rootDir, config.content);
    await this.configs.write(rootDir, config);
    const project = await this.projects.add(rootDir);
    await this.files.ensureLayout(project);
    // Задачи из input.backlog переносит в бэклог базы тот, кто создаёт проект: модуль проектов бэклог не знает
    await Promise.all([
      this.files.write(project, 'prompt', input.prompt),
      this.files.write(project, 'fixPrompt', input.fixPrompt),
    ]);
    await this.hideLoopDir(project);
    return project;
  }

  public async attach(rootDirInput: string): Promise<Project> {
    const rootDir = resolve(rootDirInput);
    await this.assertFreeFolder(rootDir);
    const loaded = await this.configs.read(rootDir);
    if (!loaded.config)
      throw new DomainError(
        'config-invalid',
        t('errors:configUnreadable', { error: loaded.error }),
      );
    this.policy.assertConsistent(loaded.config);
    const project = await this.projects.add(rootDir);
    await this.files.ensureLayout(project);
    await this.hideLoopDir(project);
    return project;
  }

  public async updateConfig(projectId: string, input: ProjectConfig): Promise<Project> {
    const project = await this.get(projectId);
    const config = this.policy.parse(input);
    await this.configs.write(project.rootDir, config);
    this.bus.publish({ type: 'config', projectId });
    const updated = await this.get(projectId);
    await this.hideLoopDir(updated);
    return updated;
  }

  // Отключение убирает проект из приложения; папка .autopilot остаётся на диске, если не просили удалить всё
  // С purge папка .autopilot (бэклог, промпты, память, логи) уходит в системную корзину. Записи в базе — итерации,
  // отчёты, журнал запусков — удаляются каскадом вместе с проектом, копии параллельной работы — с диска. Код и git ветки
  // репозиториев не трогаются
  public async remove(projectId: string, purge: boolean): Promise<void> {
    if (this.loops.isActive(projectId))
      throw new DomainError('loop-active', t('errors:loopActiveStopFirst'));
    const project = await this.get(projectId);
    if (purge) await this.trash.move(project.loopDir);
    await this.loops.removeWorktrees(projectId);
    await this.projects.remove(projectId);
  }

  public async readFile(projectId: string, key: LoopFileKey): Promise<LoopFileContent> {
    return this.files.read(await this.get(projectId), key);
  }

  public async listNotes(projectId: string): Promise<AgentNote[]> {
    return this.files.readNotes(await this.get(projectId));
  }

  public async addNote(
    projectId: string,
    text: string,
    scope: NoteScope,
    attachments: string[] = [],
  ): Promise<AgentNote[]> {
    const project = await this.get(projectId);
    // Проверка до записи: notes.json читается той же схемой, и не прошедшее её указание пропало бы молча
    if (text.trim().length > MAX_NOTE_TEXT)
      throw new DomainError('note-long', t('errors:noteLong', { max: MAX_NOTE_TEXT }));
    await this.assertAttachments(project, attachments);
    const notes = [
      ...(await this.files.readNotes(project)),
      {
        id: randomUUID(),
        text: text.trim(),
        scope,
        createdAt: new Date().toISOString(),
        attachments,
      },
    ];
    await this.files.writeNotes(project, notes);
    this.bus.publish({ type: 'notes', projectId });
    return notes;
  }

  public async saveAttachment(
    projectId: string,
    name: string,
    data: Buffer,
  ): Promise<{ file: string; ref: string }> {
    if (data.length === 0) throw new DomainError('attachment-empty', t('errors:attachmentEmpty'));
    if (data.length > MAX_ATTACHMENT_BYTES)
      throw new DomainError('attachment-too-big', t('errors:attachmentTooBig'));
    const file = await this.files.saveAttachment(await this.get(projectId), name, data);
    return { file, ref: attachmentRef(file) };
  }

  public async readAttachment(projectId: string, file: string): Promise<Buffer> {
    return this.files.readAttachment(await this.get(projectId), file);
  }

  // Абсолютные пути вложений: агент работает в своей папке, относительный путь он может не найти
  public async attachmentPaths(projectId: string, files: string[]): Promise<string[]> {
    const project = await this.get(projectId);
    await this.assertAttachments(project, files);
    return files.map(file => this.files.attachmentPath(project, file));
  }

  private async assertAttachments(project: Project, files: string[]): Promise<void> {
    for (const file of files) {
      await this.files.readAttachment(project, file).catch(() => {
        throw new DomainError('attachment-missing', t('errors:attachmentMissing', { file }));
      });
    }
  }

  public async removeNote(projectId: string, noteId: string): Promise<AgentNote[]> {
    const project = await this.get(projectId);
    const notes = (await this.files.readNotes(project)).filter(note => note.id !== noteId);
    await this.files.writeNotes(project, notes);
    this.bus.publish({ type: 'notes', projectId });
    return notes;
  }

  // Файл могли изменить агент или цикл, пока человек его правил: запись поверх чужой версии отклоняется
  public async writeFile(
    projectId: string,
    key: LoopFileKey,
    content: string,
    baseMtimeMs: number | null,
  ): Promise<number> {
    const project = await this.get(projectId);
    const current = await this.files.read(project, key);
    if (
      current.mtimeMs !== null &&
      baseMtimeMs !== null &&
      Math.abs(current.mtimeMs - baseMtimeMs) > 1
    ) {
      throw new DomainError('file-changed', t('errors:fileChanged'));
    }
    const mtimeMs = await this.files.write(project, key, content);
    this.bus.publish({ type: 'files', projectId, keys: [key] });
    return mtimeMs;
  }

  private async assertFreeFolder(rootDir: string): Promise<void> {
    const info = await stat(rootDir).catch(() => null);
    if (!info?.isDirectory())
      throw new DomainError('folder-missing', t('errors:folderMissing', { path: rootDir }));
    if (await this.projects.findByRoot(rootDir))
      throw new DomainError('project-exists', t('errors:projectExists'));
  }

  // Папка цикла скрывается от git через .git/info/exclude, иначе проверка увидит в ней незакоммиченные правки
  private async hideLoopDir(project: Project): Promise<void> {
    if (await this.git.isRepo(project.rootDir)) await this.git.excludeLocally(project.loopDir);
  }
}
