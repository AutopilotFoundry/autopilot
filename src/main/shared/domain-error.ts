// Ошибка правил приложения: код для логики, текст для человека. Слой представления отдаёт текст как есть
export class DomainError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}
