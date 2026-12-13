import type { DetectedRepo, FolderInspection } from '@shared/api';

// Разбор папки будущего проекта: git репозитории и подходящие для них проверки
export interface FolderInspectorPort {
  inspect(path: string): Promise<FolderInspection>;
  inspectRepo(rootDir: string, dir: string): Promise<DetectedRepo>;
}
