// Тексты системной оболочки: меню приложения, диалоги, значок в строке меню и системные уведомления
export const desktop = {
  menu: {
    about: 'About Autopilot',
    hide: 'Hide Autopilot',
    quit: 'Quit Autopilot',
    edit: 'Edit',
    view: 'View',
    fullscreen: 'Toggle Full Screen',
    window: 'Window',
  },
  quit: {
    stop: 'Stop and quit',
    cancel: 'Cancel',
    message: 'Loops are still running',
    detail:
      'Quitting stops them right away: current iterations are interrupted, changes stay in the working folders.',
  },
  fatal: 'Autopilot failed to start',
  tray: {
    running: 'Autopilot: running loops — {{count}}',
    iteration: '#{{number}}',
    open: 'Open',
    stopping: 'Stops after the iteration',
    stopAfter: 'Stop after the iteration',
    noProjects: 'No projects',
    openApp: 'Open Autopilot',
    mini: 'Mini window',
    quit: 'Quit',
  },
  update: {
    title: 'Autopilot {{version}} is out',
    body: 'You have {{current}}. The release link is in the app window',
  },
  digestEmpty: 'Autopilot: no iterations in the last day',
};
