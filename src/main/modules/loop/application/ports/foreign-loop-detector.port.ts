// Другой цикл (старый bash скрипт или второе приложение), уже работающий в папке проекта
export interface ForeignLoopDetectorPort {
  find(rootDir: string): Promise<string | null>;
}
