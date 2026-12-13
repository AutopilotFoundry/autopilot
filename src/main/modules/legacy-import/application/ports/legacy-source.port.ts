export interface LegacyIterationLog {
  number: number;
  mtimeMs: number;
}

// Папка старого bash цикла: текстовые файлы по имени и логи итераций. Только чтение
export interface LegacySource {
  dir: string;
  texts: Record<string, string>;
  iterationLogs: LegacyIterationLog[];
}

export interface LegacySourcePort {
  read(dir: string): Promise<LegacySource>;
}
