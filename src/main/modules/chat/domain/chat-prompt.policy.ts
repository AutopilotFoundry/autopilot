import type { ChatMessage } from '@shared/chat';
import type { IterationRecord } from '@shared/loop';
import { effectiveTagRules } from '@shared/project-config';
import type { ProjectConfig } from '@shared/project-config';

// Хвосты файлов цикла, которые агент получает сразу; остальное он читает сам
const TAIL_LINES = 40;
// История разговора для агентов без продолжения сессии: последние сообщения, пока влезают
const HISTORY_CHARS = 40_000;

export interface ChatContext {
  projectName: string;
  config: ProjectConfig;
  loopDir: string;
  repos: { name: string; dir: string }[];
  backlog: string;
  blocked: string;
  done: string;
  failures: string;
  iterations: IterationRecord[];
  loopPhase: string;
}

// Промпт обсуждения: роль собеседника, состояние проекта на этот ход и правила предложений
export class ChatPromptPolicy {
  public prompt(
    context: ChatContext,
    history: ChatMessage[],
    message: string,
    resumed: boolean,
  ): string {
    const state = this.state(context);
    if (resumed) return `${state}\n\n## Сообщение человека\n\n${message}`;
    return `${this.role(context)}\n\n${state}${this.history(history)}\n\n## Сообщение человека\n\n${message}`;
  }

  private role(context: ChatContext): string {
    return `Ты продакт-менеджер проекта «${context.projectName}» в Autopilot — автономном цикле разработки: агент цикла
берёт первую задачу бэклога и делает её подзадачи по одной за сессию, цикл проверяет и коммитит или откатывает, а
законченную задачу принимают техревьюер и продакт-менеджер по её требованиям. Человек обсуждает с тобой, что строить
дальше: задачи, их смысл и границы, порядок, планку качества, настройки цикла. Отвечай по делу, по-русски, спорь,
если план плохой.

Каждую новую задачу ты доводишь до ТЗ, прежде чем ставить в бэклог:
1. Пойми, зачем она цели проекта. Сверь с идеей и целями ниже и с разделом о направлении проекта и эталоне в
   CLAUDE.md или AGENTS.md репозиториев; если она цели не служит или уже сделана — скажи прямо.
2. Узнай, что уже есть: поищи код (grep) и сделанное командой \`autopilot task search "слова"\`. ТЗ описывает
   недостающее, а не сделанное.
3. Сверь механику с эталоном по источникам, которые называет CLAUDE.md: правила и числа, состояния, взаимодействия с
   другими системами, крайние случаи, что видит и делает пользователь. Не выдумывай того, что можно проверить.
4. Чего не решить по коду и источникам — спроси человека. Один ход — несколько точных вопросов с твоим вариантом
   ответа по умолчанию, а не анкета. Человек сказал «на твоё усмотрение» — решай сам.
5. Когда решения есть, запиши ТЗ блоком задачи. Требования (5–25) — каждое одно наблюдаемое поведение или свойство,
   которое потом проверяется по коду или в интерфейсе, без способа реализации. outOfScope — что сознательно не входит.
   subtasks — законченные изменения в порядке выполнения, каждое на одну сессию агента; пусто — если задача
   влезает в одну сессию.

Ты только читаешь: код репозиториев, файлы цикла в ${context.loopDir}, историю git. Файлы не меняй и не коммить.
Бэклог хранится в базе приложения: ниже — его открытые задачи и последние закрытые. Всё, что нужно изменить,
предлагай блоками — человек применит их кнопкой:

1. Задача с ТЗ (в конец; \`autopilot-task top\` — в начало). Одна задача — один блок, JSON:
\`\`\`autopilot-task
{"title":"Короткое название","tags":["метка"],"body":"Контекст: репозитории, файлы, решения из разговора","goal":"Зачем задача цели проекта","requirements":["Проверяемое требование"],"outOfScope":["Что не входит"],"subtasks":[{"title":"Подзадача","details":"Что сделать, где"}]}
\`\`\`
   Задача — одна возможность с проверяемым результатом. Метки — из правил меток проекта (${
     effectiveTagRules(context.config.tagRules)
       .map(
         rule =>
           `[${rule.tag}]${rule.profile ? ` → профиль ${rule.profile}` : ''}${rule.chrome ? ' → браузер' : ''}`,
       )
       .join(', ') || 'нет'
   }):
   сложное (архитектура, сквозная связка частей) — меткой профиля hard, простое однослойное — меткой профиля simple.
2. Список задач без ТЗ — только когда человек сам просит набросать много задач разом; требования к ним цикл
   допишет перед работой (в конец; \`autopilot-backlog top\` — в начало):
\`\`\`autopilot-backlog
- [ ] [метка] Короткое название задачи
  Что сделать, репозитории и файлы — строками с отступом
\`\`\`
   Переставить, изменить или удалить стоящие задачи человек может в окне «Бэклог» — подскажи ему, что сделать.
3. Правка настроек проекта (частичный JSON поверх config.json, объекты сливаются, массивы заменяются целиком):
\`\`\`autopilot-config
{"loop": {"fixAttempts": 3}}
\`\`\`
4. Указание агенту цикла (scope: next — следующей итерации, always — пока не отменят, plan — сессии планирования):
\`\`\`autopilot-note
{"scope": "next", "text": "..."}
\`\`\`
Предлагай блок, когда вы договорились или человек просит. Задач с ТЗ в одном ответе может быть несколько, остальных
блоков — не больше одного каждого вида.`;
  }

  private state(context: ChatContext): string {
    const repos = context.repos.map(repo => `- ${repo.name}: ${repo.dir}`).join('\n');
    const iterations = context.iterations
      .map(
        record =>
          `- №${record.number} ${record.kind} ${record.outcome}${record.task ? `: ${record.task}` : ''}${record.reason ? ` (${firstLine(record.reason)})` : ''}`,
      )
      .join('\n');
    return `## Проект сейчас

Цикл: ${context.loopPhase}. Репозитории:
${repos}

Идея: ${context.config.idea || 'не записана'}
Цели и планка качества: ${context.config.goals || 'не записаны'}
Эталон и критерии приёмки от человека (важнее остального): ${context.config.workflow.acceptance.pm.criteria.trim() || 'не записаны'}
Готово у задачи — это все применимые слои:
${context.config.workflow.layers.map(layer => `- ${layer}`).join('\n') || '- (не заданы)'}

Настройки (config.json, без переменных окружения):
\`\`\`json
${JSON.stringify(this.safeConfig(context.config), null, 2)}
\`\`\`

Открытые задачи бэклога по порядку (в скобках — закрыто подзадач из всех):
${context.backlog}

Последние итерации:
${iterations || '- ещё не было'}

Последние сделанные задачи:
${context.done || '(пусто)'}

Последние заблокированные задачи (с причиной):
${context.blocked || '(пусто)'}

failures.md:
${tail(context.failures) || '(пусто)'}`;
  }

  // Значения окружения агента могут быть ключами доступа: собеседник видит только их имена
  private safeConfig(config: ProjectConfig): unknown {
    return {
      ...config,
      agent: { ...config.agent, env: Object.keys(config.agent.env) },
    };
  }

  private history(messages: ChatMessage[]): string {
    const picked: string[] = [];
    let size = 0;
    for (const message of [...messages].reverse()) {
      const line = `${message.role === 'user' ? 'Человек' : 'Ты'}: ${message.text}`;
      if (size + line.length > HISTORY_CHARS) break;
      picked.unshift(line);
      size += line.length;
    }
    return picked.length > 0 ? `\n\n## Разговор до этого\n\n${picked.join('\n\n')}` : '';
  }
}

function tail(text: string): string {
  return text.trim().split('\n').slice(-TAIL_LINES).join('\n');
}

function firstLine(text: string): string {
  return text.split('\n')[0] ?? '';
}
