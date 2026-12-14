import type { AssistField, AssistSetup } from '@shared/assist';
import { assistSetupSchema } from '@shared/assist';
import { TASK_FOCUS_KINDS, TASK_FOCUS_LABELS } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

const FIELD_TASKS: Record<AssistField, string> = {
  idea: `Напиши «Идею проекта»: что строим, для кого и зачем, ключевые части и стек — 3–7 предложений простым языком.
Это читает агент цикла перед планированием задач, поэтому конкретика важнее рекламы.`,
  goals: `Напиши «Цели и планку качества»: куда движется проект ближайшее время и что считается готовым. Списком:
цели, требования к качеству (корректность, безопасность, производительность, тесты — по тому, что принято в проекте),
что запрещено (костыли, заглушки, лишние зависимости и т. п.). 6–14 пунктов, без воды.`,
  backlogRules: `Напиши правила проверки новых задач бэклога: какие задачи агенту цикла заводить нельзя или не стоит в этом
проекте (по его идее, целям и тому, что видно в коде). 3–8 коротких строк.`,
  reviewRules: `Напиши правила для ревьюера кода этого проекта: на что смотреть особо (по стеку и рискам проекта) и что не
считать дефектом. 4–10 коротких строк.`,
};

// Промпты подсказок ИИ и разбор ответа быстрой настройки
export class AssistPolicy {
  public fieldPrompt(input: {
    field: AssistField;
    config: ProjectConfig;
    repos: { name: string; dir: string }[];
    current: string;
    wish: string;
  }): string {
    return `${this.intro(input.config, input.repos)}

Задача: ${FIELD_TASKS[input.field]}
${input.current.trim() ? `\nСейчас в поле написано (улучши, сохранив решения человека):\n${input.current.trim()}\n` : ''}${input.wish.trim() ? `\nПожелание человека: ${input.wish.trim()}\n` : ''}
Сначала посмотри проект (README, документацию агентов, манифесты, структуру). Ответь только текстом поля, по-русски,
без вступления, без заголовка и без блока кода.`;
  }

  public setupPrompt(input: {
    config: ProjectConfig;
    repos: { name: string; dir: string }[];
    wish: string;
  }): string {
    const focus = TASK_FOCUS_KINDS.map(kind => `${kind} — ${TASK_FOCUS_LABELS[kind].prompt}`).join(
      '; ',
    );
    return `${this.intro(input.config, input.repos)}

Задача: быстро настроить автономный цикл для этого проекта. Изучи проект (README, документацию агентов, манифесты,
скрипты сборки и проверок, структуру) и учти пожелание человека — оно задаёт тон:
${input.wish.trim() || '(человек ничего не написал: выбери разумно по проекту)'}

Ответь только JSON без пояснений вокруг:
{
  "name": "Название проекта",
  "idea": "Что строим, для кого, ключевые части и стек — 3–7 предложений",
  "goals": "Цели и планка качества списком строк '- ...'",
  "mode": "economy | balanced | quality — сколько тратить: economy дешевле, quality строже и дороже",
  "focus": ["виды задач, которые агенту можно заводить самому: ${TASK_FOCUS_KINDS.join(', ')}"],
  "checks": [{"repo": "имя репозитория из списка", "checks": [{"name": "typecheck", "command": "npm run typecheck"}]}],
  "backlog": "3–6 первых задач в формате '- [ ] Название\\n  что сделать и DoD' — или пустая строка, если рано",
  "summary": [{"title": "Что настроено", "detail": "Почему так — одним предложением, понятно новичку"}]
}
Виды задач: ${focus}.
Проверки — только команды, которые реально есть в проекте и проходят быстро (сборка, типы, линтер, тесты). Не выдумывай.
В summary 4–8 пунктов: режим, фокус, проверки, первые задачи и всё, на что человеку стоит обратить внимание.`;
  }

  // null — ответ не разобрался
  public parseSetup(text: string): AssistSetup | null {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    let json: unknown;
    try {
      json = JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
    const parsed = assistSetupSchema.safeParse(json);
    return parsed.success ? parsed.data : null;
  }

  // Ответ поля без обёртки в блок кода
  public cleanField(text: string): string {
    const trimmed = text.trim();
    const fenced = /^```[a-z]*\n([\s\S]*?)\n```$/.exec(trimmed);
    return (fenced?.[1] ?? trimmed).trim();
  }

  private intro(config: ProjectConfig, repos: { name: string; dir: string }[]): string {
    return `Ты помогаешь человеку настроить Autopilot — автономный цикл разработки, где агент берёт задачи из бэклога,
делает их, а цикл проверяет и коммитит. Проект «${config.name}». Ты только читаешь файлы, ничего не меняешь.
Репозитории:
${repos.map(repo => `- ${repo.name}: ${repo.dir}`).join('\n')}
${config.idea.trim() ? `\nИдея, которую уже записал человек:\n${config.idea.trim()}\n` : ''}${config.goals.trim() ? `\nЦели, которые уже записал человек:\n${config.goals.trim()}\n` : ''}`;
  }
}
