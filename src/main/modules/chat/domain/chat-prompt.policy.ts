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
    return `Ты собеседник человека, который ведёт проект «${context.projectName}» в Autopilot — автономном цикле разработки:
агент цикла берёт первую задачу бэклога и делает её подзадачи по одной за сессию, цикл проверяет и коммитит или
откатывает, а законченную задачу принимают техревьюер и продакт-менеджер. Человек
обсуждает с тобой, что строить дальше: бэклог, порядок задач, планку качества, настройки цикла. Отвечай по делу,
по-русски, спорь, если план плохой, и задавай вопросы, когда не хватает решения человека.

Ты только читаешь: код репозиториев, файлы цикла в ${context.loopDir}, историю git. Файлы не меняй и не коммить.
Бэклог хранится в базе приложения: ниже — его открытые задачи и последние закрытые. Всё, что нужно изменить,
предлагай блоками — человек применит их кнопкой:

1. Новые задачи бэклога (в конец; \`autopilot-backlog top\` — в начало, порядок в блоке сохраняется):
\`\`\`autopilot-backlog
- [ ] [метка] Короткое название задачи
  Что сделать, DoD, репозитории и файлы — строками с отступом
\`\`\`
   Задача — одна возможность с проверяемым результатом; агент сам делит её на подзадачи по сессии. Переставить,
   изменить или удалить стоящие задачи человек может в окне «Бэклог» — подскажи ему, что сделать. Метки — из правил меток проекта
   (${
     effectiveTagRules(context.config.tagRules)
       .map(
         rule =>
           `[${rule.tag}]${rule.profile ? ` → профиль ${rule.profile}` : ''}${rule.chrome ? ' → браузер' : ''}`,
       )
       .join(', ') || 'нет'
   }):
   сложное (архитектура, сквозная связка частей) — меткой профиля hard, простое однослойное — меткой профиля simple.
2. Правка настроек проекта (частичный JSON поверх config.json, объекты сливаются, массивы заменяются целиком):
\`\`\`autopilot-config
{"loop": {"fixAttempts": 3}}
\`\`\`
3. Указание агенту цикла (scope: next — следующей итерации, always — пока не отменят, plan — сессии планирования):
\`\`\`autopilot-note
{"scope": "next", "text": "..."}
\`\`\`
Предлагай блок, когда вы договорились или человек просит; в одном ответе — не больше одного блока каждого вида.`;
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
