import type { ProjectConfig } from '@shared/project-config';

export type ConfigReadResult =
  { config: ProjectConfig; error: null } | { config: null; error: string };

// .autopilot/config.json проекта
export interface ConfigStorePort {
  read(rootDir: string): Promise<ConfigReadResult>;
  exists(rootDir: string): Promise<boolean>;
  write(rootDir: string, config: ProjectConfig): Promise<void>;
}
