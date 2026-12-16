import type { desktop as en } from '../en/desktop';
import type { Translation } from '../translation';

export const desktop = {
  menu: {
    about: 'О программе Autopilot',
    hide: 'Скрыть Autopilot',
    quit: 'Выйти из Autopilot',
    edit: 'Правка',
    view: 'Вид',
    fullscreen: 'Во весь экран',
    window: 'Окно',
  },
  quit: {
    stop: 'Остановить и выйти',
    cancel: 'Отмена',
    message: 'Циклы ещё работают',
    detail:
      'Выход немедленно остановит их: текущие итерации прервутся, правки останутся в рабочих папках.',
  },
  fatal: 'Autopilot не запустился',
  tray: {
    running: 'Autopilot: работает циклов — {{count}}',
    iteration: '№{{number}}',
    open: 'Открыть',
    stopping: 'Остановится после итерации',
    stopAfter: 'Остановить после итерации',
    noProjects: 'Проектов нет',
    openApp: 'Открыть Autopilot',
    mini: 'Мини-окно',
    quit: 'Выйти',
  },
  update: {
    title: 'Вышел Autopilot {{version}}',
    body: 'У тебя {{current}}. Ссылка на релиз — в окне приложения',
  },
  digestEmpty: 'Autopilot: за сутки итераций не было',
} satisfies Translation<typeof en>;
