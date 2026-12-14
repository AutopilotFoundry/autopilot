// Ротация журнала памяти цикла: живой файл держит свежие записи, старшие уходят в архив целыми записями
// Живой файл после ротации занимает эту долю порога: запас на дописывание до следующей ротации
const KEEP_SHARE = 0.4;
// Граница записи: заголовок раздела или пункт списка в начале строки
const ENTRY_START = /\n(?=#{1,4} |- |\* |\d+\. )/g;

export class MemoryRotationPolicy {
  public keepChars(limitChars: number): number {
    return Math.round(limitChars * KEEP_SHARE);
  }

  // Сколько символов начала уходит в архив: всё до первой записи, с которой хвост укладывается в keepChars.
  // 0 — переносить нечего (одна огромная запись не режется посередине)
  public cut(content: string, keepChars: number): number {
    const from = Math.max(content.length - keepChars, 0);
    if (from === 0) return 0;
    for (const match of content.matchAll(ENTRY_START)) {
      if (match.index >= from) return match.index + 1;
    }
    return 0;
  }
}
