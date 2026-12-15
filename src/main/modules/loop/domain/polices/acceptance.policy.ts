import { z } from 'zod';

import { cappedList, clippedText } from '@shared/agent-output';
import { CONTENT_SCOPE_LABELS, REVIEW_TAG } from '@shared/project-config';
import type {
  AcceptanceSettings,
  PmScope,
  PmStrictness,
  WorkflowSettings,
} from '@shared/project-config';
import type { BacklogItemRecord, Requirement, TaskDraft } from '@shared/tasks';

import { CHANGE_KINDS } from './branch.policy';
import { SEVERITY_LABELS } from './code-review.policy';
import type { ReviewFinding } from './code-review.policy';

// Сводка показывает все коммиты и файлы задачи: пропущенный в ней коммит продакт-менеджер не проверит. Предел —
// только от аномалий вроде тысяч сгенерированных файлов, и тогда сводка прямо говорит, как увидеть остальное
const DIGEST_LIMIT = 300;

// Код задачи в одном репозитории для продакт-менеджера: от какого коммита, коммиты и изменённые файлы
export interface RepoDigest {
  repo: string;
  from: string;
  commits: { sha: string; subject: string }[];
  files: { path: string; added: number; removed: number }[];
}

const gapSchema = z.object({
  title: clippedText(300).pipe(z.string().min(1)),
  details: clippedText(4000).default(''),
});
export type AcceptanceGap = z.infer<typeof gapSchema>;
const verdictSchema = z.object({
  accepted: z.boolean(),
  checked: clippedText(4000).default(''),
  missing: cappedList(gapSchema, 30).default([]),
});
export type AcceptanceVerdict = z.infer<typeof verdictSchema>;

const buildSpecSchema = z.object({
  decision: z.literal('build'),
  goal: clippedText(2000).pipe(z.string().min(1)),
  requirements: cappedList(clippedText(1000).pipe(z.string().min(1)), 40).pipe(
    z.array(z.string()).min(1),
  ),
  outOfScope: cappedList(clippedText(500).pipe(z.string().min(1)), 20).default([]),
  subtasks: cappedList(gapSchema, 20).default([]),
  // Имя ветки задачи, когда у проекта ветки по задачам; неразборчивое не мешает требованиям
  kind: z.enum(CHANGE_KINDS).optional().catch(undefined),
  slug: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(48)
    .optional()
    .catch(undefined),
});
export type BuildSpec = z.infer<typeof buildSpecSchema>;
const specSchema = z.discriminatedUnion('decision', [
  buildSpecSchema,
  z.object({
    decision: z.literal('reject'),
    reason: clippedText(1000).pipe(z.string().min(1)),
  }),
]);
export type FeatureSpec = z.infer<typeof specSchema>;

// Следующий шаг приёмки после круга техревью или продакт-менеджера: вернуть подзадачами, отдать человеку или пропустить
export type GateStep =
  { kind: 'return'; gaps: AcceptanceGap[] } | { kind: 'block'; reason: string } | { kind: 'pass' };

interface ProjectBrief {
  projectName: string;
  idea: string;
  goals: string;
  workflow: WorkflowSettings;
  repos: string;
  // У проекта своя ветка на задачу: продакт-менеджер называет её
  taskBranches: boolean;
}

// Сколько символов заметки подзадачи видит продакт-менеджер: остальное он найдёт в коде
const NOTE_LIMIT = 600;

// Приёмка задачи бэклога в режиме complete. Продакт-менеджер до работы пишет требования и делит задачу на подзадачи,
// сверяя её с целью проекта; когда подзадачи закрыты, техревьюер смотрит только её код, затем продакт-менеджер
// решает по требованиям. У каждого свой лимит возвратов; исчерпан — задача уходит человеку
export class AcceptancePolicy {
  // Нужны ли задаче требования: продакт-менеджер включён, требований ещё нет, задачу вообще принимают
  public needsSpec(item: BacklogItemRecord, acceptance: AcceptanceSettings): boolean {
    return acceptance.pm.enabled && !item.specced && this.accepts(item);
  }

  // Исправления по ревью кода принимать не нужно: ревью их и завело
  public accepts(item: BacklogItemRecord): boolean {
    return !item.tags.includes(REVIEW_TAG);
  }

  // null — продакт-менеджер не оставил разборчивого вердикта
  public verdict(text: string): AcceptanceVerdict | null {
    const verdict = this.parse(text, verdictSchema);
    // Отказ без списка недостающего не даёт циклу, что делать: такой вердикт считается неразборчивым
    if (verdict && !verdict.accepted && verdict.missing.length === 0) return null;
    return verdict;
  }

  // null — продакт-менеджер не оставил разборчивых требований
  public spec(text: string): FeatureSpec | null {
    return this.parse(text, specSchema);
  }

  public requirements(spec: BuildSpec): Requirement[] {
    return spec.requirements.map((text, index) => ({ id: `R${index + 1}`, text }));
  }

  // Техревью: находки не ниже порога возвращаются, пока не исчерпан лимит. Исчерпан — решает продакт-менеджер,
  // если он есть (находки уходят ему), иначе задача отдаётся человеку
  public afterReview(
    relevant: ReviewFinding[],
    item: BacklogItemRecord,
    acceptance: AcceptanceSettings,
  ): GateStep {
    if (relevant.length === 0) return { kind: 'pass' };
    if (item.reviewReturns < acceptance.techReview.maxReturns)
      return { kind: 'return', gaps: relevant.map(finding => this.findingGap(finding)) };
    if (acceptance.pm.enabled) return { kind: 'pass' };
    return {
      kind: 'block',
      reason: `техревью возвращало задачу ${item.reviewReturns} раз, замечания остались: ${relevant
        .map(finding => finding.title)
        .join('; ')}`,
    };
  }

  public afterVerdict(
    verdict: AcceptanceVerdict,
    item: BacklogItemRecord,
    acceptance: AcceptanceSettings,
  ): GateStep {
    if (verdict.accepted) return { kind: 'pass' };
    if (item.pmReturns < acceptance.pm.maxReturns) return { kind: 'return', gaps: verdict.missing };
    return {
      kind: 'block',
      reason: `продакт-менеджер возвращал задачу ${item.pmReturns} раз, не хватает: ${verdict.missing
        .map(gap => gap.title)
        .join('; ')}`,
    };
  }

  // Продакт-менеджер не оставил решения: круг засчитывается, иначе приёмка крутилась бы бесконечно. Пока круги есть —
  // приёмка повторится; исчерпаны — задача уходит человеку
  public afterSilence(item: BacklogItemRecord, acceptance: AcceptanceSettings): GateStep {
    if (item.pmReturns < acceptance.pm.maxReturns) return { kind: 'return', gaps: [] };
    return {
      kind: 'block',
      reason: `продакт-менеджер не дал разборчивого решения, кругов было ${item.pmReturns}`,
    };
  }

  // Подзадача из недостающего: возвраты с пометкой, откуда они
  public subtask(gap: AcceptanceGap, from: 'pm' | 'review' | 'spec'): TaskDraft {
    const origin =
      from === 'spec'
        ? ''
        : from === 'review'
          ? 'Возвращено техревью приёмки. '
          : 'Возвращено продакт-менеджером. ';
    return { title: gap.title, body: `${origin}${gap.details}`.trim(), tags: [] };
  }

  public reviewFocus(item: BacklogItemRecord): string {
    const lines = [
      `Это техревью задачи «${item.title}»: в диапазонах только её код, другие места не ревьюй.`,
    ];
    if (item.lastReturned.length > 0)
      lines.push(
        `Повторный круг. В прошлый раз вернули — проверь, что исправлено:\n${item.lastReturned.map(title => `- ${title}`).join('\n')}`,
      );
    return lines.join('\n');
  }

  public specPrompt(
    input: ProjectBrief & {
      item: BacklogItemRecord;
      nextItems: string[];
      specPath: string;
    },
  ): string {
    const { workflow, item } = input;
    const criteria = workflow.acceptance.pm.criteria.trim();
    const existing = item.subtasks.map(subtask => `- ${subtask.title}`).join('\n');
    return `Ты продакт-менеджер проекта «${input.projectName}». Автономный агент собирается делать задачу бэклога; до первой
строки кода ты определяешь, что значит «готово», и делишь задачу на подзадачи. Агент делает по одной подзадаче за
сессию, а когда все закрыты — ты сам принимаешь задачу по своим требованиям. Никого не спрашивай.

Задача:
${item.title}${item.body ? `\n${item.body}` : ''}
${existing ? `\nПодзадачи, которые уже стоят:\n${existing}\n` : ''}${input.nextItems.length > 0 ? `\nСледующие задачи бэклога (в эту не включай):\n${input.nextItems.map(title => `- ${title}`).join('\n')}\n` : ''}
Идея проекта:
${input.idea || '(не описана)'}

Цели и планка качества:
${input.goals || '(не описаны)'}
${criteria ? `\nЭталон и критерии приёмки от человека (важнее остального):\n${criteria}\n` : ''}
Готово — это все применимые слои:
${workflow.layers.map(layer => `- ${layer}`).join('\n')}
Наполнение по решению человека: ${CONTENT_SCOPE_LABELS[workflow.content].prompt}.

Репозитории:
${input.repos}

Как работать:
1. Перепроверь цель. Найди в CLAUDE.md или AGENTS.md репозиториев раздел о направлении проекта и эталоне, сверь с ним
   идею и цели выше. Сформулируй, зачем эта задача цели проекта. Если она цели не служит, противоречит ей или уже
   сделана — откажись (decision "reject") и объясни почему.
2. Узнай, что уже есть: поищи код (grep) и сделанное раньше командой \`autopilot task search "слова"\`. Требования
   описывают недостающее до готовности, а не сделанное.
3. Сверь с эталоном: источники, которые называют CLAUDE.md и критерии человека. Опиши механику целиком, как в
   эталоне: правила и числа, состояния, взаимодействия с другими системами, крайние случаи, что видит и делает
   пользователь. Не выдумывай того, что можно проверить по источникам. Ищи только в путях, которые они называют:
   поиск по всему диску (find /, find ~) запрещён.
4. requirements (5–25): каждое — одно наблюдаемое поведение или свойство, которое ты потом проверишь по коду или в
   интерфейсе; без способа реализации. Охвати применимые слои и наполнение. Только то, без чего задача не готова.
5. outOfScope — что сознательно не входит, чтобы агент не расползался.
6. subtasks — подзадачи, которых ещё нет, в порядке выполнения: каждая — законченное изменение, которое агент
   закоммитит за одну сессию. Не повторяй стоящие. Пусто — если стоящих хватает${item.subtasks.length === 0 ? ' или задача влезает в одну сессию' : ''}.${
     input.taskBranches
       ? `
7. kind и slug — ветка задачи: kind — вид изменения по Conventional Commits (${CHANGE_KINDS.join(', ')}), slug — 2–4
   английских слова через дефис, суть задачи (item-durability).`
       : ''
   }

Код не правь, не коммить: любая правка будет откатена. Единственное, что ты пишешь, — файл ${input.specPath} с JSON
одного из видов:
{"decision":"build","goal":"Зачем задача цели проекта","requirements":["Проверяемое требование"],"outOfScope":["Что не входит"],"subtasks":[{"title":"Подзадача","details":"Что сделать, где"}]${input.taskBranches ? ',"kind":"feat","slug":"short-name"' : ''}}
{"decision":"reject","reason":"Почему задачу делать не нужно"}
`;
  }

  // Планирование продакт-менеджером, когда задачи ставит он: открытых задач нет, он заводит следующие по цели
  // проекта. rules — фокус, размер задач и команды бэклога, общие с планированием агента
  public planPrompt(
    input: ProjectBrief & { analysisPath: string; maxTasks: number; rules: string },
  ): string {
    const { workflow } = input;
    const criteria = workflow.acceptance.pm.criteria.trim();
    return `Ты продакт-менеджер проекта «${input.projectName}». Открытых задач в бэклоге нет, и новые задачи в этом проекте
ставишь ты: автономный агент только делает их. Реши, что проекту нужнее всего дальше. Никого не спрашивай.

Идея проекта:
${input.idea || '(не описана)'}

Цели и планка качества:
${input.goals || '(не описаны)'}
${criteria ? `\nЭталон и критерии от человека (важнее остального):\n${criteria}\n` : ''}
Готово у каждой задачи — это все применимые слои:
${workflow.layers.map(layer => `- ${layer}`).join('\n')}

Репозитории:
${input.repos}

Как работать:
1. Найди в CLAUDE.md или AGENTS.md репозиториев раздел о направлении проекта и эталоне. Сверь с ним, что уже есть:
   код (grep) и сделанное раньше (\`autopilot task search "слова"\`). Заблокированное там же: не ставь его снова без
   новой причины.
2. Прочитай идеи агента в ${input.analysisPath}: он записывает туда то, что заметил по ходу работы.
3. Сначала — начатые и недоделанные возможности (нет интерфейса, нет связки частей, нет наполнения), затем новые по
   эталону, по важности для пользователя.
4. Заведи до ${input.maxTasks} задач командой autopilot task add. Каждая — возможность целиком для пользователя, с телом:
   зачем она цели проекта и что в неё входит. Требования и подзадачи ты напишешь отдельно, перед работой над задачей.

Код и файлы не правь, не коммить: любая правка будет откатена.
${input.rules}
`;
  }

  // Повторная сдача после возврата продакт-менеджера: он уже смотрел задачу и видит только новые коммиты
  public repeatRound(item: BacklogItemRecord): boolean {
    return item.pmReturns > 0 && Object.keys(item.accepted).length > 0;
  }

  public verdictPrompt(
    input: ProjectBrief & {
      item: BacklogItemRecord;
      findings: ReviewFinding[];
      // Проверка вживую: у сессии есть браузер; required — без живой проверки не принимать
      live: { browser: boolean; required: boolean };
      verdictPath: string;
      digest: RepoDigest[];
      repeat: boolean;
    },
  ): string {
    const { workflow, item, repeat, live } = input;
    const pm = workflow.acceptance.pm;
    const criteria = workflow.acceptance.pm.criteria.trim();
    const bases = Object.entries(item.bases);
    const requirements =
      item.requirements.length > 0
        ? `Требования, которые ты утвердил до работы (сверяй каждое):
${item.requirements.map(requirement => `- ${requirement.id}. ${requirement.text}`).join('\n')}${
            item.outOfScope.length > 0 ? `\nНе входит: ${item.outOfScope.join('; ')}` : ''
          }
Зачем задача проекту: ${item.goal}`
        : `Требований до работы не писали: готово — это применимые слои ниже${criteria ? ' и критерии человека' : ''}.`;
    // Что продакт-менеджер вернул в прошлый раз: подзадачи его последнего возврата (заводятся одной пачкой). lastReturned
    // мог перезаписать техревьюер, поэтому возвращённое берётся из подзадач
    const fromPm = item.subtasks.filter(subtask => subtask.origin === 'acceptance');
    const lastReturn = fromPm.reduce(
      (latest, subtask) => (subtask.createdAt > latest ? subtask.createdAt : latest),
      '',
    );
    const returned = fromPm.filter(subtask => subtask.createdAt === lastReturn);
    const done = (repeat ? returned : item.subtasks)
      .filter(subtask => subtask.status === 'done')
      .map(
        subtask =>
          `- ${subtask.title}${subtask.note ? ` — ${subtask.note.slice(0, NOTE_LIMIT)}` : ''}`,
      )
      .join('\n');
    const repeated = repeat
      ? `\nЭто повторная сдача. Остальное ты уже проверил в прошлом круге и не возвращал: не перепроверяй это. Проверь
только, что исправлено возвращённое, по новым коммитам из сводки, и нет ли в них явных поломок:
${returned.map(subtask => `- ${subtask.title}`).join('\n')}\n`
      : item.lastReturned.length > 0
        ? `\nЗадачу возвращал техревьюер:\n${item.lastReturned.map(title => `- ${title}`).join('\n')}\n`
        : '';
    const digest =
      input.digest.length > 0
        ? input.digest.map(entry => this.digestText(entry)).join('\n\n')
        : '(новых коммитов нет)';
    const findings =
      input.findings.length > 0
        ? `\nТехревьюер исчерпал круги возвратов, но замечания остались. Реши по каждому: важное для пользователя —
верни в missing, остальное прими как есть и упомяни в checked:
${input.findings.map(finding => `- (${SEVERITY_LABELS[finding.severity]}) ${finding.title}${finding.files.length > 0 ? ` — ${finding.files.join(', ')}` : ''}`).join('\n')}\n`
        : '';
    return `Ты продакт-менеджер проекта «${input.projectName}». Автономный агент закрыл все подзадачи задачи бэклога.
Решаешь ты: готова ли она для пользователя, а не только написана. Никого не спрашивай.

Задача: ${item.title}${item.body ? `\n${item.body}` : ''}

${requirements}

${repeat ? 'Подзадачи, сделанные после возврата' : 'Сделанные подзадачи'} с заметками агента:
${done || '(нет заметок)'}

Репозитории:
${input.repos}

Сводка кода ${repeat ? 'после твоего прошлого решения' : 'задачи'} (коммиты и изменённые файлы, +добавлено −удалено строк):
${digest}
${bases.length > 0 ? `\nВесь код задачи — \`git diff <база>..HEAD\`, базы: ${bases.map(([repo, sha]) => `${repo} ${sha.slice(0, 10)}`).join(', ')}.\n` : ''}
Слои «готово»:
${workflow.layers.map(layer => `- ${layer}`).join('\n')}

Аспекты качества, по каждому применимому вынеси суждение:
${workflow.acceptance.pm.aspects.map(aspect => `- ${aspect}`).join('\n') || '- (не заданы)'}

Наполнение по решению человека: ${CONTENT_SCOPE_LABELS[workflow.content].prompt}. Больше этого не требуй, меньше — не принимай.

Планка качества проекта:
${input.goals || 'production-уровень'}
${criteria ? `\nЭталон и критерии приёмки от человека (важнее остального):\n${criteria}\n` : ''}${repeated}${findings}
Как принимать:
1. ${workflow.acceptance.techReview.enabled ? 'Технику кода уже проверил ревьюер: не повторяй ревью, смотри, что задача делает для пользователя.' : 'Отдельного техревью нет: попутно отмечай явные дефекты логики и надёжности, но главное — что задача делает для пользователя.'}
2. Начинай со сводки и заметок: по ним найди, где сделано каждое ${repeat ? 'возвращённое' : item.requirements.length > 0 ? 'требование' : 'применимый слой'}.
   Открывай только эти места кусками (\`git diff <от>..HEAD -- <файл>\`, grep, sed -n), не исследуй проект и не
   читай файлы целиком. Сводка — карта, а не доказательство: каждое требование подтверди кодом, а не заголовком
   коммита или заметкой. Не нашёл места по сводке — ищи grep по диффу, прежде чем решать. Изменённые файлы, которые не
   относятся ни к одному требованию, тоже просмотри: там бывают поломки соседнего. Убедись, что слои связаны — данные доходят до интерфейса, действия интерфейса доходят до
   логики, нет заглушек и «пока нет».
3. ${this.liveStep(live)}
4. ${this.scopeStep(pm.scope, repeat)}
5. ${this.strictnessStep(pm.strictness)} Не требуй того, чего нет в требованиях, слоях и критериях; не придирайся к
   стилю. Каждое недостающее — конкретное законченное изменение на одну сессию агента${item.requirements.length > 0 ? ', с номером требования в названии' : ''}.

Код не правь, не коммить: любая правка будет откатена. Единственное, что ты пишешь, — файл ${input.verdictPath} с JSON:
{"accepted":false,"checked":"что и как проверил: требования, слои, аспекты","missing":[{"title":"Чего не хватает, коротко","details":"Где и что сделать, файлы"}]}
accepted: true — только если задача готова целиком; тогда missing пустой.
`;
  }

  // Как проверять: вживую в браузере или по коду; при обязательной живой проверке без неё задача не принимается
  private liveStep(live: { browser: boolean; required: boolean }): string {
    if (live.required)
      return live.browser
        ? 'Проверь задачу вживую в браузере (Claude in Chrome): запусти приложение, пройди основной сценарий, пустые и ошибочные состояния. Это обязательно: если браузер или приложение не запустились, не принимай — верни в missing подзадачу «Проверить вживую: …» с причиной.'
        : 'Человек требует живой проверки, а браузера у сессии нет: запусти приложение командами и проверь сценарий так, как увидит пользователь. Не смог проверить вживую — не принимай, верни в missing подзадачу «Проверить вживую: …» с причиной.';
    return live.browser
      ? 'Протыкай задачу в браузере (Claude in Chrome), если у неё есть интерфейс: основной сценарий, пустые и ошибочные состояния. Если браузер недоступен, проверь по коду и запиши это в checked.'
      : 'Проверяй по коду, приложение не запускай: окна, кнопки, состояния и их связь с данными.';
  }

  // Охват приёмки: только сделанное в задаче или весь пользовательский сценарий возможности
  private scopeStep(scope: PmScope, repeat: boolean): string {
    if (scope === 'flow' && !repeat)
      return 'Проверь возможность целиком, как её увидит пользователь: весь сценарий от входа до результата, вместе с частями, которые были до задачи. Сломанное или недоделанное в этом сценарии верни, даже если задача его не трогала.';
    return 'Проверяй только сделанное в задаче: её требования и её код. Что было до задачи и в ней не менялось, не оценивай.';
  }

  private strictnessStep(strictness: PmStrictness): string {
    return strictness === 'blocking'
      ? 'Возвращай только блокирующее: без чего возможностью нельзя пользоваться, нарушенное требование, поломку. Мелкие недочёты упомяни в checked и прими.'
      : 'Возвращай всё недостающее по требованиям, слоям и аспектам.';
  }

  private digestText(entry: RepoDigest): string {
    const from = entry.from.slice(0, 10);
    const commits = entry.commits.slice(0, DIGEST_LIMIT);
    const files = entry.files.slice(0, DIGEST_LIMIT);
    const more = (total: number, shown: number, command: string): string =>
      total > shown
        ? `\n  … и ещё ${total - shown}: их тоже проверь, полный список — \`${command}\``
        : '';
    return `${entry.repo} (от ${from}):
Коммиты:
${commits.map(commit => `  ${commit.sha.slice(0, 10)} ${commit.subject}`).join('\n')}${more(entry.commits.length, commits.length, `git log --oneline ${from}..HEAD`)}
Файлы:
${files.map(file => `  ${file.path} +${file.added} −${file.removed}`).join('\n')}${more(entry.files.length, files.length, `git diff --stat ${from}..HEAD`)}`;
  }

  private findingGap(finding: ReviewFinding): AcceptanceGap {
    const files = finding.files.length > 0 ? ` Файлы: ${finding.files.join(', ')}` : '';
    return {
      title: `Исправь (${SEVERITY_LABELS[finding.severity]}): ${finding.title}`,
      details: `${finding.details}${files}`.trim(),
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
