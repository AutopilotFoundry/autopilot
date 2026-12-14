import { z } from 'zod';

import { cappedList, clippedText } from '@shared/agent-output';
import { ACCEPTANCE_TAG, CONTENT_SCOPE_LABELS } from '@shared/project-config';
import type { WorkflowSettings } from '@shared/project-config';

const handoffSchema = z.object({
  feature: clippedText(300).pipe(z.string().min(1)),
  summary: clippedText(8000).default(''),
  howToCheck: clippedText(4000).default(''),
});
export type Handoff = z.infer<typeof handoffSchema>;

const gapSchema = z.object({
  title: clippedText(300).pipe(z.string().min(1)),
  details: clippedText(4000).default(''),
});
const verdictSchema = z.object({
  accepted: z.boolean(),
  checked: clippedText(4000).default(''),
  missing: cappedList(gapSchema, 30).default([]),
});
export type AcceptanceVerdict = z.infer<typeof verdictSchema>;

// Приёмка сданной возможности: что показать приёмщику, как читать сдачу и вердикт, какие задачи вернуть
export class AcceptancePolicy {
  // null — сдача неразборчива
  public handoff(text: string): Handoff | null {
    return this.parse(text, handoffSchema);
  }

  // null — приёмщик не оставил разборчивого вердикта
  public verdict(text: string): AcceptanceVerdict | null {
    const verdict = this.parse(text, verdictSchema);
    // Отказ без списка недостающего не даёт циклу, что делать: такой вердикт считается неразборчивым
    if (verdict && !verdict.accepted && verdict.missing.length === 0) return null;
    return verdict;
  }

  public prompt(input: {
    projectName: string;
    handoff: Handoff;
    workflow: WorkflowSettings;
    goals: string;
    repos: string;
    browser: boolean;
    verdictPath: string;
  }): string {
    const { handoff, workflow } = input;
    const layers = workflow.layers.map(layer => `- ${layer}`).join('\n');
    const criteria = workflow.acceptance.criteria.trim();
    return `Ты независимый приёмщик проекта «${input.projectName}». Автономный агент сдал возможность как законченную.
Твоя задача — проверить, что она действительно готова для пользователя, а не только написана. Никого не спрашивай.

Сданная возможность: ${handoff.feature}

Что сделано, со слов агента:
${handoff.summary || '(агент не описал)'}

Как проверить, со слов агента:
${handoff.howToCheck || '(агент не описал)'}

Репозитории:
${input.repos}

Готово — это все применимые к возможности слои:
${layers}

Аспекты качества, по каждому вынеси суждение:
${workflow.acceptance.aspects.map(aspect => `- ${aspect}`).join('\n') || '- (не заданы)'}

Наполнение по решению человека: ${CONTENT_SCOPE_LABELS[workflow.content].prompt}. Больше этого не требуй, меньше — не принимай.

Планка качества проекта:
${input.goals || 'production-уровень'}
${criteria ? `\nЭталон и критерии приёмки от человека (важнее остального):\n${criteria}\n` : ''}
Как принимать:
1. Найди код возможности во всех слоях (git log, grep) и проверь, что каждый слой есть и связан с остальными:
   данные доходят до интерфейса, действия интерфейса доходят до логики, нет заглушек и «пока нет».
2. ${input.browser ? 'Протыкай возможность в браузере (Claude in Chrome), если у неё есть интерфейс: открой, пройди основной сценарий и пустые/ошибочные состояния. Если браузер недоступен, проверь по коду и запиши это в checked.' : 'Браузера в этой сессии нет: интерфейс проверь по коду — окна, кнопки, состояния и их связь с данными.'}
3. Пройди аспекты качества: каждый применимый к возможности должен быть в порядке.
4. Сверь с эталоном и критериями человека, если они есть: чего не хватает по сравнению с ними.
5. Не придирайся к стилю и мелочам, не требуй того, чего нет в слоях и критериях. Каждое недостающее — конкретное
   законченное изменение, которое влезает в одну сессию агента.

Код не правь, не коммить, бэклог и файлы цикла не меняй: любая правка будет откатена. Единственное, что ты пишешь, —
файл ${input.verdictPath} с JSON:
{"accepted":false,"checked":"что и как проверил, коротко по слоям и аспектам","missing":[{"title":"Чего не хватает, коротко","details":"Где и что сделать, файлы"}]}
accepted: true — только если возможность готова целиком; тогда missing пустой.
`;
  }

  // Задача бэклога на недостающее: название возможности впереди, чтобы агент доделал её, а не начал другую
  public task(
    feature: string,
    gap: AcceptanceVerdict['missing'][number],
  ): { title: string; body: string; tags: string[] } {
    return {
      title: `${feature}: ${gap.title}`,
      body: gap.details ? `Возвращено с приёмки. ${gap.details}` : 'Возвращено с приёмки.',
      tags: [ACCEPTANCE_TAG],
    };
  }

  private parse<T>(text: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>): T | null {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return null;
    }
    const parsed = schema.safeParse(json);
    return parsed.success ? parsed.data : null;
  }
}
