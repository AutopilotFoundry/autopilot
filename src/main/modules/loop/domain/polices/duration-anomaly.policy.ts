// Подозрительно долгая итерация: дольше медианы недавних в заданное число раз.
// Нужна история хотя бы из нескольких итераций, а короткие итерации не тревожат
const MIN_HISTORY = 5;
const MIN_ALERT_MS = 10 * 60_000;

export class DurationAnomalyPolicy {
  // Через сколько от начала итерации предупреждать; null — не следить или истории мало
  public thresholdMs(recentDurationsMs: number[], factor: number): number | null {
    if (factor <= 0) return null;
    const durations = recentDurationsMs.filter(value => value > 0).sort((a, b) => a - b);
    if (durations.length < MIN_HISTORY) return null;
    const middle = Math.floor(durations.length / 2);
    const median =
      durations.length % 2 === 0
        ? ((durations[middle - 1] ?? 0) + (durations[middle] ?? 0)) / 2
        : (durations[middle] ?? 0);
    return Math.max(MIN_ALERT_MS, median * factor);
  }
}
