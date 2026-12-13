// Запрещённые команды проекта: шаблон, под который попал вызов инструмента агента
export class CommandBanPolicy {
  // Шаблоны проверены схемой конфигурации; пустой текст вызова ни с чем не сравнивается
  public match(command: string, patterns: string[]): string | null {
    if (!command) return null;
    return patterns.find((pattern) => new RegExp(pattern).test(command)) ?? null;
  }
}
