import { isAbsolute, join, relative, resolve } from 'node:path';

import { LIBRARY_ENV } from '@shared/library';
import { LOOP_DIR_NAME } from '@shared/loop';
import type { SlotPortLease } from '@shared/loop';
import type { ProjectConfig, RepoConfig } from '@shared/project-config';

import { DomainError } from '../../../shared/domain-error';
import { t } from '../../../shared/i18n';

export { LOOP_DIR_NAME };
// Прежнее имя папки цикла: такие проекты переезжают в LOOP_DIR_NAME при первом обращении
export const LEGACY_LOOP_DIR_NAME = '.ai-loop';

// Проект: папка на диске и её конфигурация. Битая конфигурация не мешает открыть проект, но не даёт запустить цикл
export class Project {
  public constructor(
    public readonly id: string,
    public readonly rootDir: string,
    public readonly createdAt: string,
    private readonly loadedConfig: ProjectConfig | null,
    public readonly configError: string | null,
  ) {}

  public get loopDir(): string {
    return join(this.rootDir, LOOP_DIR_NAME);
  }

  // Библиотека материалов видео-проекта: файлы человека вне git, общие для всех слотов
  public get libraryDir(): string {
    return join(this.loopDir, 'library');
  }

  public get logsDir(): string {
    return join(this.loopDir, 'logs');
  }

  public get name(): string {
    return this.loadedConfig?.name ?? this.rootDir.split('/').at(-1) ?? this.rootDir;
  }

  public get maybeConfig(): ProjectConfig | null {
    return this.loadedConfig;
  }

  public get config(): ProjectConfig {
    if (!this.loadedConfig) {
      throw new DomainError(
        'config-invalid',
        t('errors:projectConfigUnreadable', {
          error: this.configError ?? t('errors:projectConfigNoFile'),
        }),
      );
    }
    return this.loadedConfig;
  }

  public get workDir(): string {
    return this.inside(this.config.workDir);
  }

  public repoDir(repo: RepoConfig): string {
    return this.inside(repo.path);
  }

  // Репозиторий в самой папке проекта, даже если проект увиден из слота: здесь живёт основная ветка, которую
  // двигает очередь слияния
  public sourceDir(repo: RepoConfig): string {
    return this.inside(repo.path);
  }

  // Номер слота параллельной работы; null — работа в самих репозиториях проекта
  public get slot(): number | null {
    return null;
  }

  // Окружение команд проекта (агент, проверки, подготовка). У видео-проекта — путь библиотеки материалов: шаблон
  // копирует её в public/library перед рендером. У слота параллельной работы ещё его порты и номер
  public get env(): Record<string, string> {
    return this.loadedConfig?.kind === 'content' ? { [LIBRARY_ENV]: this.libraryDir } : {};
  }

  // Порты проекта по имени: у слота — выданные ему, иначе базовые из настроек
  public get ports(): Record<string, number> {
    return Object.fromEntries(
      (this.loadedConfig?.parallel.ports ?? []).map(port => [port.name, port.base]),
    );
  }

  // Подстановка {port:имя} и {slot} в командах проверок, подготовки и окружения: команда работает и в слоте,
  // и в самой папке (там слот — 0)
  public expand(command: string): string {
    const ports = this.ports;
    return command
      .replace(/\{port:([\w-]+)\}/g, (match, name: string) =>
        name in ports ? String(ports[name]) : match,
      )
      .replaceAll('{slot}', String(this.slot ?? 0));
  }

  // Путь внутри проекта: открывать в Finder и писать можно только сюда
  public contains(path: string): boolean {
    const rel = relative(this.rootDir, resolve(path));
    return !rel.startsWith('..') && !isAbsolute(rel);
  }

  private inside(path: string): string {
    const full = resolve(this.rootDir, path);
    if (!this.contains(full))
      throw new DomainError('path-outside', t('errors:pathOutside', { path }));
    return full;
  }
}

// Проект, увиденный из слота параллельной работы: репозитории — копии (git worktree) в папке слота с той же
// раскладкой, что в проекте (соседние репозитории находят друг друга теми же относительными путями). Файлы цикла
// (.autopilot) — общие, в самом проекте
export class SlotProject extends Project {
  public constructor(
    base: Project,
    private readonly slotNumber: number,
    public readonly slotRoot: string,
    private readonly leases: SlotPortLease[],
  ) {
    super(base.id, base.rootDir, base.createdAt, base.maybeConfig, base.configError);
  }

  public override get slot(): number {
    return this.slotNumber;
  }

  public override get workDir(): string {
    return this.mapped(super.workDir);
  }

  public override repoDir(repo: RepoConfig): string {
    return this.mapped(super.repoDir(repo));
  }

  public override get env(): Record<string, string> {
    return {
      ...super.env,
      AUTOPILOT_SLOT: String(this.slotNumber),
      // docker compose поднимает в каждом слоте свои контейнеры и сеть
      COMPOSE_PROJECT_NAME: `autopilot-${this.id.slice(0, 8)}-slot${this.slotNumber}`,
      ...Object.fromEntries(this.leases.map(lease => [lease.env, String(lease.port)])),
    };
  }

  public override get ports(): Record<string, number> {
    return Object.fromEntries(this.leases.map(lease => [lease.name, lease.port]));
  }

  public get portLeases(): SlotPortLease[] {
    return this.leases;
  }

  // Тот же слот с перечитанной конфигурацией проекта: правки настроек действуют со следующей работы слота
  public rebind(base: Project): SlotProject {
    return new SlotProject(base, this.slotNumber, this.slotRoot, this.leases);
  }

  private mapped(path: string): string {
    return join(this.slotRoot, relative(this.rootDir, path));
  }
}
