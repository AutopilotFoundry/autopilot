import type { ProjectConfig } from '@shared/project-config';
import type { BacklogItemRecord } from '@shared/tasks';

// Виды изменений по Conventional Commits, которые подставляются в {type} ветки задачи
export const CHANGE_KINDS = ['feat', 'fix', 'refactor', 'perf', 'docs', 'test', 'chore'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

// Теги задачи, по которым понятен вид изменения, если продакт-менеджер его не назвал
const TAG_KINDS = new Map<string, ChangeKind>([
  ['fix', 'fix'],
  ['bug', 'fix'],
  ['review', 'fix'],
  ['refactor', 'refactor'],
  ['perf', 'perf'],
  ['docs', 'docs'],
  ['test', 'test'],
  ['chore', 'chore'],
]);

const SLUG_WORDS = 5;
const SLUG_LENGTH = 48;

// Кириллица латиницей для имени ветки из русского названия задачи
const CYRILLIC = 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
// Твёрдый и мягкий знак (_) пропадают
const LATIN = 'a b v g d e e zh z i y k l m n o p r s t u f h ts ch sh sch _ y _ e yu ya'
  .split(' ')
  .map(letter => (letter === '_' ? '' : letter));

// Имена веток цикла: ветка запуска, ветка задачи и ветка, где остаются коммиты откатенной итерации
export class BranchPolicy {
  // Ветка запуска prefix/ММДД-ЧЧММ; второй запуск в ту же минуту получает суффикс -2, -3…
  public runBranch(prefix: string, at: Date, attempt = 1): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    const stamp = `${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}`;
    return attempt === 1 ? `${prefix}/${stamp}` : `${prefix}/${stamp}-${attempt}`;
  }

  // Работает ли проект в ветках задач: по настройке или потому, что параллельные слоты всегда ведут задачу в её ветке
  public usesTaskBranches(config: ProjectConfig): boolean {
    return config.loop.branchMode === 'task' || config.parallel.slots > 1;
  }

  public failedBranch(branch: string, iteration: number): string {
    return `${branch}-failed-${iteration}`;
  }

  // Ветка задачи по шаблону проекта: вид и имя от продакт-менеджера, иначе по тегам и названию задачи
  public taskBranch(
    pattern: string,
    item: BacklogItemRecord,
    hint: { kind?: ChangeKind | undefined; slug?: string | undefined } = {},
  ): string {
    const slug = (hint.slug ? this.slug(hint.slug) : '') || this.slug(item.title) || 'task';
    return pattern.replaceAll('{type}', hint.kind ?? this.kind(item)).replaceAll('{slug}', slug);
  }

  // Имя, занятое веткой другой задачи, получает суффикс -2, -3…
  public numbered(branch: string, attempt: number): string {
    return attempt === 1 ? branch : `${branch}-${attempt}`;
  }

  private kind(item: BacklogItemRecord): ChangeKind {
    for (const tag of item.tags) {
      const kind = TAG_KINDS.get(tag.toLowerCase());
      if (kind) return kind;
    }
    return 'feat';
  }

  // Латиница в нижнем регистре через дефис, первые слова названия
  private slug(text: string): string {
    const latin = [...text.toLowerCase()]
      .map(char => {
        const index = CYRILLIC.indexOf(char);
        return index === -1 ? char : (LATIN[index] ?? '');
      })
      .join('');
    const words = latin.split(/[^a-z0-9]+/).filter(word => word.length > 0);
    const slug = words.slice(0, SLUG_WORDS).join('-');
    return slug.length > SLUG_LENGTH ? slug.slice(0, SLUG_LENGTH).replace(/-[^-]*$/, '') : slug;
  }
}
