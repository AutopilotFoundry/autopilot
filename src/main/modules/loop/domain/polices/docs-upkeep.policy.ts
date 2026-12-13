// Когда агенту сверять документ проекта с кодом: не в каждой итерации, а раз в N задач,
// чтобы документ не отставал и не съедал токены каждой сессии
export class DocsUpkeepPolicy {
  public isDue(iterationNumber: number, everyIterations: number): boolean {
    return everyIterations > 0 && iterationNumber % everyIterations === 0;
  }
}
