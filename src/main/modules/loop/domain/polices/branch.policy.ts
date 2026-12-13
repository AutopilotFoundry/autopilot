// Имена веток цикла: ветка запуска и ветка, где остаются коммиты откатенной итерации
export class BranchPolicy {
  // Ветка запуска prefix/ММДД-ЧЧММ; второй запуск в ту же минуту получает суффикс -2, -3…
  public runBranch(prefix: string, at: Date, attempt = 1): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    const stamp = `${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
    return attempt === 1 ? `${prefix}/${stamp}` : `${prefix}/${stamp}-${attempt}`;
  }

  public failedBranch(branch: string, iteration: number): string {
    return `${branch}-failed-${iteration}`;
  }
}
