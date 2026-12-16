import type { home as en } from '../en/home';
import type { Translation } from '../translation';

export const home = {
  title: 'Все проекты',
  running: '{{active}} из {{total}} в работе',
  noAgentTitle: 'Ни один агент не найден',
  noAgent:
    'Цикл запускает агента через его CLI: claude, codex или opencode. Установи один из них или укажи путь в <settings>настройках</settings>.',
  loadFailed: 'Проекты не загрузились',
  welcomeTitle: 'Цикл, который работает, пока тебя нет',
  welcome:
    'Агент берёт первую задачу из бэклога, делает её во всех репозиториях проекта, цикл проверяет сборку и линт, коммитит или откатывает, и переходит к следующей. Здесь видно, что он сделал, и можно вмешаться.',
  newProject: 'Новый проект',
  newProjectAbout: 'Выбери папку, опиши идею, настрой репозитории, проверки и модели.',
  import: 'Перенести старый цикл',
  importAbout: 'Папка с loop.bash: настройки, промпты, бэклог и история итераций переедут копией.',
  onboarding: {
    agentFound: 'Агент найден: {{version}}',
    installAgent: 'Установи Claude Code, Codex или OpenCode',
    agentPaths: 'Пути к агентам',
    git: 'Git: {{version}}',
    installGit: 'Установи git',
    projectReady: 'Первый проект подключён',
    addProject: 'Заведи проект или перенеси старый цикл',
    newProject: 'Новый проект',
    allDone: 'Всё готово к работе: агент, git и первый проект на месте.',
    hide: 'Скрыть',
    title: 'Перед первым запуском',
    about: 'Три шага, и цикл сможет работать, пока тебя нет.',
    done: 'сделано',
    notDone: 'не сделано',
    next: 'Дальше: {{shortcut}} — палитра команд, вкладка «Отчёт» — что агент сделал, пока тебя не было.',
  },
  card: {
    none: 'итераций не было',
    configBroken: 'конфигурация не читается',
    tasks_one: '{{count}} задача в бэклоге',
    tasks_few: '{{count}} задачи в бэклоге',
    tasks_many: '{{count}} задач в бэклоге',
    tasks_other: '{{count}} задачи в бэклоге',
  },
} satisfies Translation<typeof en>;
