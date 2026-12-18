import type { ProjectConfig } from '@shared/project-config';

// Сессия агента по токену команды autopilot: проект, итерация, задача и папка, где она работает (копия слота
// при параллельной работе)
export interface MediaSession {
  projectId: string;
  iterationId: string;
  itemId: string | null;
  workDir: string;
  // Библиотека материалов человека: образцы из public/library берутся отсюда, даже если шаблон их ещё не скопировал
  libraryDir: string;
  config: ProjectConfig;
}

export interface MediaSessionPort {
  session(token: string): MediaSession | null;
}

export interface SecretSourcePort {
  secret(name: string): string | null;
}
