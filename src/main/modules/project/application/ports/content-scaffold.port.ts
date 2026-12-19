import type { ContentSettings } from '@shared/content';

// Заготовка видео-проекта в папке: шаблон исходников роликов и git репозиторий, если их ещё нет
export interface ContentScaffoldPort {
  prepare(rootDir: string, content: ContentSettings): Promise<void>;
}
