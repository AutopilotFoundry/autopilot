import type { agent as en } from '../en/agent';
import type { Translation } from '../translation';

export const agent = {
  review: {
    seeReview: 'см. ревью',
    commits: '. Коммиты: {{commits}}',
    rework: 'Доработай итерацию №{{number}} «{{title}}»: {{comment}}{{commits}}',
    finish:
      'Доведи работу итерации №{{number}} «{{title}}» из ветки {{branch}}: перенеси нужное и исправь причину отката ({{reason}}){{comment}}',
    revertAll: 'Отмени коммиты итерации №{{number}} ({{commits}}) через git revert{{reason}}',
    revertConflict:
      'Отмени коммит {{repo}} {{sha}} итерации №{{number}}: git revert дал конфликт{{reason}}',
  },
  gateway: {
    subtaskClosed: 'Подзадача уже закрыта',
    doneNext: 'Отмечено. Следующая подзадача — в следующей сессии: {{title}}',
    doneLast: 'Отмечено. Это была последняя подзадача: задачу примет приёмка',
    split:
      'Добавлено подзадач: {{count}}, сразу за текущей. Закоммить сделанное и отметь его через done',
    blocked: 'Задача передана человеку. Заверши сессию',
    added: 'Добавлено задач в конец бэклога: {{count}}',
  },
  taskView: {
    task: 'Задача: {{title}}',
    goal: 'Зачем: {{goal}}',
    requirements:
      'Требования продакт-менеджера (по ним задачу примут, когда закроются все подзадачи):\n{{list}}',
    outOfScope: 'Не входит, не делай: {{list}}',
    subtasks: 'Подзадачи:\n{{list}}',
    current: 'Текущая подзадача — делай только её:\n{{title}}',
    nothing: 'Ничего не найдено',
    refusalHuman: 'Новые задачи в этом проекте ставит человек',
    refusalPm: 'Новые задачи в этом проекте ставит продакт-менеджер',
    heading: '## Бэклог — команда autopilot task',
    done: 'autopilot task done "что сделано, коротко"  — подзадача готова и закоммичена; обязательно в конце сессии',
    split:
      "autopilot task split <<'EOF'               — подзадача больше одной сессии: части встанут сразу за ней,",
    splitTail:
      '[{"title":"…","body":"…"}]                    закоммить сделанное и отметь его через done',
    block:
      'autopilot task block "почему"              — без нарушения требований не сделать: задача уйдёт человеку',
    add: "autopilot task add <<'EOF'                 — новая задача в конец бэклога (только по фокусу проекта)",
    search:
      'autopilot task search "слова"              — сделанное и заблокированное раньше: проверь перед новой работой',
    list: 'autopilot task list                        — открытые задачи коротко',
    show: 'autopilot task show                        — текущая задача целиком',
    refused: '{{refusal}}: add недоступна.',
  },
  ban: {
    git: 'Команда «{{command}}» остановлена: пушить и вливать в основные ветки в этом проекте решает человек. Не делай этого ни этой командой, ни другой. Коммить в текущую ветку и продолжай задачу.',
    pattern:
      'Команда «{{command}}» запрещена правилом проекта (шаблон `{{pattern}}`) и остановлена. Не запускай её и похожие на неё, продолжи задачу без неё.',
  },
  attachments:
    '\nВложения человека — открой и учти (картинки смотри инструментом чтения файлов):\n{{list}}',
  probe: 'Ответь одним словом: ok',
  browserProbe:
    'Вызови mcp__claude-in-chrome__tabs_context_mcp один раз. Если вызов удался, ответь ровно CONNECTED. Иначе ответь ERROR: и дословный текст ошибки инструмента.',
} satisfies Translation<typeof en>;
