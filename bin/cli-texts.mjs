// Тексты CLI по языкам. CLI — обычный скрипт вне сборки, поэтому словарь свой; язык берётся у запущенного
// приложения (тот же, что в его интерфейсе), а без приложения — из LANG
export const TEXTS = {
  en: {
    help: `autopilot — remote for the autonomous Claude Code loop

  autopilot                      open the app
  autopilot list                 projects and loop states
  autopilot status [project]     loop state
  autopilot start <project> [--dirty]   run (--dirty: with uncommitted changes)
  autopilot stop <project> [--now|--revert]  stop after the iteration (--now: immediately, changes stay;
                                 --revert: immediately, the iteration changes are reverted)
  autopilot skip <project>       interrupt the current iteration, the loop continues
  autopilot plan <project> [--dirty]    one planning session
  autopilot review <project> [--project] review new commits (or the whole project)
  autopilot note <project> <text> [--always|--plan]  a note for the agent: the next iteration, until cancelled
                                 (--always) or when planning (--plan); without text — show the queue
  autopilot steer <project> <text>     steer the agent mid way: the session continues with the instruction
  autopilot log <project> [N]    the latest journal lines
  autopilot call <channel> [json] any API call
  autopilot task <command>       the backlog from a loop agent session: autopilot task help

A project is its name or folder path.`,
    taskHelp: `autopilot task — the backlog from a loop agent session

  autopilot task show              the current task and subtask in full
  autopilot task done "what was done"  the subtask is done and committed
  autopilot task split <<'EOF'     the subtask is too big: the parts go right after the current one
  [{"title":"…","body":"…","tags":[]}]
  EOF
  autopilot task block "why"       the task cannot be done without breaking the requirements: it goes to a human
  autopilot task add <<'EOF'       new tasks at the end of the backlog (JSON as for split)
  autopilot task list              open tasks, briefly
  autopilot task search "words"    done and blocked work from before

The command text goes as arguments or on stdin; JSON for split and add is a list or a single object.`,
    scopes: { next: 'next iteration', always: 'until cancelled', plan: 'when planning' },
    phases: {
      stopped: 'stopped',
      starting: 'starting',
      working: 'working',
      verifying: 'verifying',
      fixing: 'fixing',
      'rolling-back': 'rolling back',
      'idle-pause': 'paused',
      'fail-pause': 'paused after rollback',
      'waiting-limit': 'waiting for limit',
      'waiting-schedule': 'waiting for work hours',
      'waiting-power': 'waiting for power',
      stopping: 'stopping',
    },
    notRunning: 'Autopilot is not running: open the app or run autopilot',
    noProject: 'Name a project: its name or path',
    notFound: name => `Project “${name}” not found`,
    ambiguous: name => `The name “${name}” is ambiguous: give the path`,
    iteration: number => `iteration ${number}`,
    stopping: 'stops after the iteration',
    noProjects: 'No projects',
    started: name => `${name}: the loop is running`,
    stop: {
      soft: 'stops after the current iteration',
      now: 'stopping immediately',
      revert: 'stopping, the iteration changes are being reverted',
    },
    noNotes: name => `${name}: no notes`,
    noteAdded: (name, scope) => `${name}: note added (${scope})`,
    noteText: 'The note text is required',
    steered: name => `${name}: the agent stopped and continues with the instruction`,
    skipped: name => `${name}: the iteration is being interrupted, its changes will be reverted`,
    planned: name => `${name}: the planning session is running`,
    reviewed: (name, whole) =>
      `${name}: the review of ${whole ? 'the whole project' : 'new commits'} is running or queued before the next iteration`,
    taskOnly: 'Backlog commands are available only in an Autopilot loop session',
  },
  ru: {
    help: `autopilot — пульт автономного цикла Claude Code

  autopilot                      открыть приложение
  autopilot list                 проекты и состояние циклов
  autopilot status [проект]      состояние цикла
  autopilot start <проект> [--dirty]   запустить (--dirty: с незакоммиченными правками)
  autopilot stop <проект> [--now|--revert]  остановить после итерации (--now: немедленно, правки остаются;
                                 --revert: немедленно, правки итерации откатываются)
  autopilot skip <проект>        прервать текущую итерацию, цикл продолжится
  autopilot plan <проект> [--dirty]    одна сессия планирования
  autopilot review <проект> [--project] ревью новых коммитов (или всего проекта)
  autopilot note <проект> <текст> [--always|--plan]  указание агенту: следующей итерации, пока не отменю
                                 (--always) или при планировании (--plan); без текста — показать очередь
  autopilot steer <проект> <текст>     поправить агента на ходу: сессия продолжится с указанием
  autopilot log <проект> [N]     последние строки журнала
  autopilot call <канал> [json]  любой вызов API
  autopilot task <команда>       бэклог из сессии агента цикла: autopilot task help

Проект — имя или путь к папке.`,
    taskHelp: `autopilot task — бэклог из сессии агента цикла

  autopilot task show              текущая задача и подзадача целиком
  autopilot task done "что сделано"  подзадача готова и закоммичена
  autopilot task split <<'EOF'     подзадача велика: части встанут сразу за текущей
  [{"title":"…","body":"…","tags":[]}]
  EOF
  autopilot task block "почему"    задачу не сделать без нарушения требований: она уйдёт человеку
  autopilot task add <<'EOF'       новые задачи в конец бэклога (JSON как у split)
  autopilot task list              открытые задачи коротко
  autopilot task search "слова"    сделанное и заблокированное раньше

Текст команды — аргументами или на stdin; JSON для split и add — списком или одним объектом.`,
    scopes: { next: 'следующей итерации', always: 'пока не отменю', plan: 'при планировании' },
    phases: {
      stopped: 'остановлен',
      starting: 'запускается',
      working: 'работает',
      verifying: 'проверка',
      fixing: 'починка',
      'rolling-back': 'откат',
      'idle-pause': 'пауза',
      'fail-pause': 'пауза после отката',
      'waiting-limit': 'ждёт лимит',
      'waiting-schedule': 'ждёт рабочего окна',
      'waiting-power': 'ждёт зарядки',
      stopping: 'останавливается',
    },
    notRunning: 'Autopilot не запущен: открой приложение или выполни autopilot',
    noProject: 'Укажи проект: имя или путь',
    notFound: name => `Проект «${name}» не найден`,
    ambiguous: name => `Имя «${name}» неоднозначно: укажи путь`,
    iteration: number => `итерация ${number}`,
    stopping: 'остановится после итерации',
    noProjects: 'Проектов нет',
    started: name => `${name}: цикл запущен`,
    stop: {
      soft: 'остановится после текущей итерации',
      now: 'останавливается немедленно',
      revert: 'останавливается, правки итерации откатываются',
    },
    noNotes: name => `${name}: указаний нет`,
    noteAdded: (name, scope) => `${name}: указание добавлено (${scope})`,
    noteText: 'Нужен текст указания',
    steered: name => `${name}: агент остановлен и продолжит с указанием`,
    skipped: name => `${name}: итерация прерывается, её правки откатятся`,
    planned: name => `${name}: сессия планирования запущена`,
    reviewed: (name, whole) =>
      `${name}: ревью ${whole ? 'всего проекта' : 'новых коммитов'} запущено или поставлено перед следующей итерацией`,
    taskOnly: 'Команды бэклога доступны только в сессии цикла Autopilot',
  },
};

export const INTL_TAGS = { en: 'en-US', ru: 'ru-RU' };

// Язык без приложения: первая часть LANG или LC_ALL, поддержанная словарём, иначе английский
export function systemLocale() {
  const tag = (
    process.env.LC_ALL ||
    process.env.LC_MESSAGES ||
    process.env.LANG ||
    ''
  ).toLowerCase();
  const base = tag.split(/[-_.]/)[0];
  return base in TEXTS ? base : 'en';
}
