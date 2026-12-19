import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  extensionOf,
  isLibraryImage,
  LIBRARY_EXTENSIONS,
  LIBRARY_KINDS,
  MAX_LIBRARY_BYTES,
} from '@shared/library';
import type { LibraryFileInfo, LibraryKind } from '@shared/library';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';
import type { Project } from '../../project';

// Превью в окне — только картинки разумного размера: окно получает их data URL
const PREVIEW_MAX_BYTES = 25 * 1024 * 1024;
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

// Файлы библиотеки видео-проекта в .autopilot/library/<вид>/. Описания файлов — в настройках проекта (content.library),
// здесь только диск: загрузка с проверкой вида и размера, удаление, превью и список того, что лежит на диске
export class LibraryService {
  public constructor(private readonly projects: { get(projectId: string): Promise<Project> }) {}

  public async save(
    projectId: string,
    kind: LibraryKind,
    name: string,
    data: Buffer,
  ): Promise<string> {
    if (data.length === 0) throw new DomainError('library-empty', t('errors:libraryEmpty'));
    if (data.length > MAX_LIBRARY_BYTES)
      throw new DomainError('library-too-big', t('errors:libraryTooBig'));
    const extension = extensionOf(name);
    if (!LIBRARY_EXTENSIONS[kind].includes(extension))
      throw new DomainError('library-kind', t('errors:libraryKind', { kind, extension }));
    const project = await this.projects.get(projectId);
    const dir = join(project.libraryDir, kind);
    await mkdir(dir, { recursive: true });
    const base = this.slug(name.slice(0, name.length - extension.length - 1)) || kind;
    const taken = new Set(await readdir(dir));
    let file = `${base}.${extension}`;
    for (let index = 2; taken.has(file); index++) file = `${base}-${index}.${extension}`;
    await writeFile(join(dir, file), data);
    return `${kind}/${file}`;
  }

  public async remove(projectId: string, file: string): Promise<void> {
    const project = await this.projects.get(projectId);
    await rm(join(project.libraryDir, file), { force: true });
  }

  public async preview(projectId: string, file: string): Promise<string | null> {
    if (!isLibraryImage(file)) return null;
    const project = await this.projects.get(projectId);
    const path = join(project.libraryDir, file);
    const info = await stat(path).catch(() => null);
    if (!info || info.size > PREVIEW_MAX_BYTES) return null;
    const data = await readFile(path);
    return `data:${MIME[extensionOf(file)] ?? 'application/octet-stream'};base64,${data.toString('base64')}`;
  }

  public async files(projectId: string): Promise<LibraryFileInfo[]> {
    const project = await this.projects.get(projectId);
    const root = project.libraryDir;
    const result: LibraryFileInfo[] = [];
    for (const kind of LIBRARY_KINDS) {
      const names = await readdir(join(root, kind)).catch(() => []);
      for (const name of names) {
        const path = join(root, kind, name);
        const info = await stat(path).catch(() => null);
        if (info?.isFile()) result.push({ file: `${kind}/${name}`, bytes: info.size, path });
      }
    }
    return result;
  }

  // Имя файла из имени загрузки: латиница, цифры, дефис — путь одинаково читается в любой ОС и в URL
  private slug(name: string): string {
    return name
      .normalize('NFKD')
      .replace(/[^\w-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase()
      .slice(0, 60);
  }
}
