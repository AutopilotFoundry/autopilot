import type { IterationCounts, IterationPageQuery, StatsSummary } from '@shared/api';
import type { IterationRecord, IterationReview } from '@shared/loop';

import type { FileMarks, Iteration } from '../../domain/iteration.entity';

export interface IterationRepositoryPort {
  save(iteration: Iteration): Promise<void>;
  // Пачка одной транзакцией: перенос истории ложится целиком или никак
  saveMany(records: IterationRecord[]): Promise<void>;
  findById(iterationId: string): Promise<IterationRecord | null>;
  // Ревью меняет только своё поле: отметки и процесс итерации не трогаются
  setReview(iterationId: string, review: IterationReview): Promise<IterationRecord>;
  // Страница истории от новых к старым; before — номер, с которого продолжить
  list(projectId: string, limit: number, before: number | null): Promise<IterationRecord[]>;
  // Страница для списка в окне: фильтр по итогу и поиск идут в базе, по всей истории
  page(query: IterationPageQuery): Promise<{ items: IterationRecord[]; total: number }>;
  counts(projectId: string): Promise<IterationCounts>;
  latest(projectId: string): Promise<IterationRecord | null>;
  // Итерации, начатые в периоде, по порядку, с размерами файлов памяти цикла на их старте
  between(
    projectId: string,
    from: string,
    to: string,
  ): Promise<{ record: IterationRecord; marks: FileMarks | null }[]>;
  maxNumber(projectId: string): Promise<number>;
  stats(projectId: string, since: string | null): Promise<StatsSummary>;
  // Итерации, оборванные падением приложения: процессы их агентов надо добить
  findRunning(): Promise<Iteration[]>;
}
