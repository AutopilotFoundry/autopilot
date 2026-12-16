export { createProjectModule } from './project.module';
export type { ProjectModule } from './project.module';
export { Project, SlotProject, LOOP_DIR_NAME } from './domain/project.entity';
export type { LoopActivity } from './application/project.service';
export type { ProjectService } from './application/project.service';
export { MEMORY_KEYS } from './application/ports/loop-files.port';
export type {
  LoopFilesPort,
  LoopFileContent,
  MemoryKey,
} from './application/ports/loop-files.port';
export type { ConfigStorePort } from './application/ports/config-store.port';
export type { FolderInspectorPort } from './application/ports/folder-inspector.port';
export { ProjectOrmEntity } from './infrastructure/persistence/project-orm.entity';
export { CONFIG_FILE_NAME } from './infrastructure/files/config-store';
export { ARCHIVE_DIR, LOOP_FILE_NAMES, NOTES_FILE_NAME } from './infrastructure/files/loop-files';
export { DEFAULT_BACKLOG } from './domain/prompt-templates';
