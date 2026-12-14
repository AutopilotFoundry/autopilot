// Версии вида major.minor.patch: сравнение по числам, нечисловое считается нулём
export function compareVersions(a: string, b: string): number {
  const parse = (value: string): number[] =>
    value.split('.').map(part => Number.parseInt(part, 10) || 0);
  const [left, right] = [parse(a), parse(b)];
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}
