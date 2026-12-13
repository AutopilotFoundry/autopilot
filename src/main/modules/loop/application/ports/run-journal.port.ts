import type { RunSpending } from '../../domain/polices/run-budget.policy';

export interface ActiveRun {
  projectId: string;
  branch: string | null;
  startedAt: string;
  spending: RunSpending;
}

// Журнал идущих запусков: запись живёт, пока цикл работает. Запись, пережившая перезапуск приложения,
// значит, что приложение упало посреди работы, и запуск надо продолжить
export interface RunJournalPort {
  save(run: ActiveRun): Promise<void>;
  remove(projectId: string): Promise<void>;
  list(): Promise<ActiveRun[]>;
}
