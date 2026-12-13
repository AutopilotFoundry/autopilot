// Сделанные задачи уходят из бэклога в done.md, невыполнимые ("- [!]") в blocked.md: агент читает только открытое
export interface ArchiveSplit {
  backlog: string;
  done: string;
  blocked: string;
}

const TASK_LINE = /^- \[( |x|!)\]/;

export class BacklogArchivePolicy {
  public split(markdown: string): ArchiveSplit {
    const kept: string[] = [];
    const done: string[] = [];
    const blocked: string[] = [];
    let target: string[] | null = null;
    for (const line of markdown.split('\n')) {
      const task = TASK_LINE.exec(line);
      if (task) {
        target = task[1] === 'x' ? done : task[1] === '!' ? blocked : null;
      } else if (!/^\s+\S/.test(line)) {
        // Продолжение задачи — только строки с отступом
        target = null;
      }
      (target ?? kept).push(line);
    }
    return { backlog: kept.join('\n'), done: this.block(done), blocked: this.block(blocked) };
  }

  private block(lines: string[]): string {
    return lines.length > 0 ? `${lines.join('\n')}\n` : '';
  }
}
