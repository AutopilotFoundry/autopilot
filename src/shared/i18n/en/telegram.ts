// Telegram бот: карточки проектов, бэклог, указания, уведомления и справка. Разметка — HTML Telegram
export const telegram = {
  phase: {
    stopped: 'stopped',
    starting: 'starting',
    working: 'working',
    verifying: 'verifying',
    fixing: 'fixing',
    'rolling-back': 'rolling back',
    'idle-pause': 'paused',
    'fail-pause': 'paused after rollback',
    'waiting-limit': 'waiting for the limit reset',
    'waiting-schedule': 'waiting for work hours',
    'waiting-power': 'waiting for power',
    'waiting-check': 'waiting for your check',
    stopping: 'stopping',
  },
  outcome: {
    running: 'running',
    committed: 'done',
    'backlog-updated': 'backlog updated',
    empty: 'no changes',
    'rolled-back': 'rolled back',
    interrupted: 'interrupted',
  },
  projects: {
    title: '📋 <b>Projects</b>',
    backlogTitle: '🗺 <b>Backlog</b> · which project?',
    empty:
      '📋 <b>Projects</b>\n\nEmpty so far. Create the first project in the app — it shows up here right away.',
  },
  tasks_one: '{{count}} task in the queue',
  tasks_other: '{{count}} tasks in the queue',
  backlogEmpty: 'the backlog is empty',
  card: {
    nextTitle: '⏭ Next in the queue',
    stopping: ' · <i>stops after the iteration</i>',
    planning: 'planning the backlog',
    next: 'Next: {{task}}',
    nextShort: 'next: {{task}}',
    resumeAt: '⏱ resumes at <b>{{time}}</b>',
    last: 'last: {{outcome}}',
    updated: 'updated {{time}}',
    slots: '🧩 <b>Slots</b>',
    slotIdle: '{{slot}} · 💤 free',
    slotBusy: '{{slot}} · {{icon}} #{{number}} {{task}}',
    merges: '🔀 <b>Merge queue</b> · {{count}}',
  },
  buttons: {
    run: '▶️ Run',
    plan: '🧭 Plan',
    keep: '↩️ Do not stop',
    stopAfter: '⏸ After the iteration',
    halt: '⏹ Stop…',
    wake: '⏩ Do not wait',
    skip: '⏭ Skip the iteration',
    backlog: '🗺 Backlog',
    log: '📜 Journal',
    report: '📊 Report',
    note: '✍️ Note',
    notes: '📌 Notes',
    projects: '‹ Projects',
    refresh: '🔄 Refresh',
    back: '‹ Back',
    project: '‹ Project',
    periods: '‹ Periods',
    cancel: 'Cancel',
    openProject: '📋 Open project',
    projectShort: '📋 Project',
    runAgain: '▶️ Run again',
    runDirty: '▶️ Run with the changes',
    keepChanges: 'Keep the changes',
    revertChanges: 'Revert the changes',
    lastRun: 'Last run',
    day: 'Day',
    week: 'Week',
    newNote: '✍️ New',
    help: '❓ How to use',
    noteNext: '📝 On the next iteration',
    noteAlways: '📌 Always',
    notePlan: '🧭 When planning',
    noteTask: '🗺 Add as a backlog task',
    steerNow: '⚡️ Steer the agent now',
    steerContinue: '▶️ Continue with the current changes',
    steerRevert: '↩️ Revert the changes and start over',
    stops: 'Stops',
    limits: 'Limits',
    eventsAll: 'All',
    eventsFailures: 'Rollbacks',
    eventsOff: 'None',
    skipSlot: '⏭ Slot {{slot}}',
    merge: '🔀 Merge «{{title}}»',
    mergeRetry: '🔁 Retry «{{title}}»',
    mergeDrop: '🗑 Remove',
  },
  halt: '<b>{{project}}</b> · stop now?\n\nThe agent session will be cut off. The changes of the current iteration can stay in the working folders or be reverted.',
  reportRange: '📊 <b>{{project}}</b> · report for which period?',
  range: {
    'since-last': 'since the last view',
    'last-run': 'last run',
    '24h': 'last day',
    '7d': 'last week',
  },
  report: {
    none: 'There were no iterations.',
    done: '<b>Done</b>',
    rollbacks: '<b>Rollbacks</b>',
    next: 'Next: {{task}}',
  },
  iteration: {
    fixes: '{{count}} fixes',
    whyRollback: '<b>Why it rolled back</b>',
    reason: '<b>Reason</b>',
    failedBranch: '🌿 The work is saved in branch <code>{{branch}}</code>',
    title: '#{{number}} {{outcome}}',
    commits: '{{count}} commits',
  },
  duration: {
    minutes: '{{minutes}} min',
    hours: '{{hours}} h {{minutes}} min',
  },
  commands: {
    status: 'Projects and what they are doing',
    run: 'Run the loop',
    stop: 'Stop after the current iteration',
    skip: 'Interrupt the iteration, the loop continues',
    plan: 'One planning session',
    review: 'Review new commits',
    backlog: 'Backlog: tasks, marks, order',
    task: 'Add a task to the backlog',
    note: 'A note for the agent for the next iteration',
    steer: 'Steer the agent right now',
    log: 'The latest journal lines',
    report: 'Report for a run, a day or a week',
    notify: 'Which events to send',
    help: 'How to control',
  },
  menu: { projects: '📋 Projects', backlog: '🗺 Backlog', more: '⚙️ More' },
  legacyMenu: { notify: '🔔 Notifications', help: '❓ How to use' },
  placeholder: 'A note for the agent or a task…',
  help: `<b>How to use</b>

📋 <b>Projects</b> — the project card is the remote: run, stop, skip an iteration, journal, report. It updates in place.

🗺 <b>Backlog</b> — the agent’s task queue. Open a task by its number: mark it done, block it, make it next or delete it. “➕ Task” adds a new one.

✍️ <b>Note for the agent</b> — just write text in the chat. The bot asks what to do with it: steer the agent now (keeping the current changes or reverting them), take it into account on the next iteration, keep it always or add it as a task.

📎 <b>Photos and files</b> — send a screenshot, an album or a document with a caption: the bot offers the same as for text, and the agent gets the attachments.

📌 <b>Notes</b> — in the project card: all active notes, each removed with a button.

🔔 <b>Notifications</b> — iteration results, stops and limits arrive on their own. What to send — in “⚙️ More”.

<i>The bot works while Autopilot is running on the computer.</i>
<blockquote expandable><b>Commands for those who like typing</b>
/run, /stop, /skip, /plan — run, stop after the iteration, skip the iteration, plan
/backlog — the backlog, /task text — a new task
/note text — a note for the next iteration
/steer text — steer the agent right now
/log, /report — journal and report
If there are several projects, the project name goes first: /run royalis</blockquote>`,
  welcome: `✅ <b>The chat is connected to Autopilot</b>

Iteration results, stops and limits will arrive here. You can also control the loops from here.

Start with the <b>📋 Projects</b> button below. Any text in the chat is a note for the agent or a new task.`,
  noteKind: {
    next: 'a note for the next iteration',
    always: 'a permanent note',
    plan: 'a note for planning',
    steer: 'a correction for the agent, the iteration changes stay',
    revert: 'a correction for the agent, the iteration changes are reverted, the task starts over',
  },
  scope: {
    next: '📝 next iteration',
    always: '📌 always',
    plan: '🧭 when planning',
  },
  confirm: {
    run: {
      title: 'run the loop?',
      yes: '▶️ Yes, run',
      about:
        'The agent will take backlog tasks one by one: changes and commits, then checks — the iteration is accepted or rolled back. It fills an empty backlog by itself.\n\n🗺 {{tasks}}',
    },
    plan: {
      title: 'plan the backlog?',
      yes: '🧭 Yes, plan',
      about:
        'One session: the agent studies the project and adds tasks to the backlog. It does not change code, the loop stops after the session.',
    },
    stop: {
      title: 'stop after the iteration?',
      yes: '⏸ Yes, stop',
      aboutIteration: 'Iteration #{{number}} finishes and passes the checks, then the loop stops.',
      about: 'The loop stops without starting the next iteration.',
    },
    skip: {
      title: 'skip the iteration?',
      yes: '⏭ Yes, skip',
      about:
        'The current iteration is cut off and its changes are reverted: commits go to a separate branch, changes go to git stash. The loop takes the next task.',
    },
  },
  files: '\n📎 attachments: {{count}}',
  unknownCommand: 'Unknown command /{{name}}. All commands are in /help',
  noAnswer: 'The app did not answer, try again',
  noProjects: 'No projects yet: create the first one in the app.',
  whichProject: '✍️ For which project?{{files}}\n<blockquote>{{text}}</blockquote>',
  noCaption: 'no caption',
  projectNotFound: 'Project not found',
  staleButton: 'The button is outdated',
  dirty:
    '⚠️ <b>{{project}}</b>\n{{error}}.\n\nRun on top of these changes? The agent will see them as part of the working tree.',
  failed: 'Did not work: {{error}}',
  done: {
    run: 'The loop is running',
    runDirty: 'The loop is running on top of uncommitted changes',
    plan: 'A planning session is running',
    review: 'The review is running or will run before the next iteration',
    stop: 'Stops after the current iteration',
    now: 'Stopped, the iteration changes stayed in the working folders',
    revert: 'Stopped, the iteration changes are being reverted',
    keep: 'The stop is cancelled, the loop continues',
    wake: 'The wait is skipped',
    skip: 'The iteration is being interrupted, its changes will be reverted',
    merge: {
      merge: '«{{title}}» will be merged',
      retry: '«{{title}}» is back in the merge queue',
      drop: '«{{title}}» removed from the merge queue',
    },
  },
  journal: '📜 <b>{{project}}</b> · journal',
  journalEmpty: '<i>The journal is empty</i>',
  buildingReport: 'Building the report…',
  nameFirst: 'Put the project first: /{{command}} <i>project text</i>\nProjects: {{projects}}',
  notePrompt:
    '✍️ <b>{{project}}</b> · a note for the agent\n\nWrite it in one message — then you choose when to apply it.',
  textChoice:
    '✍️ <b>{{project}}</b> · what to do with the {{what}}?{{files}}\n<blockquote expandable>{{text}}</blockquote>',
  message: 'message',
  text: 'text',
  noteDone: '✅ <b>{{project}}</b> · {{what}}\n<blockquote expandable>{{text}}</blockquote>',
  processed: 'This text is already processed',
  savingFiles: 'Saving the attachments…',
  seeAttachments: 'See the attachments',
  attachmentsTask: 'A task about the attachments',
  steer: {
    title: '⚡️ <b>{{project}}</b> · steer the agent now',
    question: 'What to do with the changes of the current iteration?',
    safe: '<i>A revert loses nothing: the attempt’s commits go to a separate branch, changes go to git stash.</i>',
    working:
      '<i>A revert is possible only while the agent works on the task, not while it fixes a check.</i>',
    slot: 'Slot {{slot}}:',
  },
  notes: {
    failed: 'Could not read the notes: {{error}}',
    title: '📌 <b>{{project}}</b> · notes for the agent',
    empty: 'No notes. Any text in the chat or “✍️ New” adds one.',
    changed: 'The list has changed — here is a fresh one',
    removed: 'Note {{index}} removed',
  },
  notify:
    '🔔 <b>Notifications</b>\nWhat to send to this chat.\n\n<b>Iteration results</b>\n<i>The daily digest and the rest are in the app settings.</i>',
  resolve: {
    notFound: 'Project “{{name}}” not found. Choose:',
    several: 'Several projects match, choose:',
  },
  backlog: {
    filters: { o: 'Queued', d: 'Done', b: 'Blocked' },
    status: { open: '⏳ queued', done: '✅ done', blocked: '⛔ blocked' },
    title: '🗺 <b>{{project}}</b> · backlog',
    counts: '{{tasks}} · done {{done}}',
    countsBlocked: '{{tasks}} · done {{done}} · blocked {{blocked}}',
    emptyQueue: 'The queue is empty. Add a task with the button below or run planning.',
    empty: 'Nothing here yet.',
    inWork: ' ← <b>in progress</b>',
    inWorkPlain: 'in progress',
    add: '➕ Task',
    task: 'task',
    taskNumber: 'task {{number}}',
    deleteQuestion: 'Delete the task from the backlog?',
    deleteYes: '🗑 Yes, delete',
    markDone: '✅ Done',
    block: '⛔ Block',
    top: '⬆️ Make it next',
    reopen: '↩️ Back to the queue',
    toList: '‹ To the list',
    delete: '🗑 Delete',
    doneNotice: '{{title}}marked done',
    openNotice: '{{title}}is back in the queue',
    blockNotice: '{{title}}is blocked: the agent will skip it',
    topNotice: '{{title}}goes next',
    deleteNotice: '{{title}}deleted',
    emptyTitle: 'Empty title: the task was not added',
    added: 'The task is added to the end of the queue',
    addedNotice: '\n\n✔︎ Added to the end of the queue',
    newTitle: '➕ <b>{{project}}</b> · new task',
    newHint: 'Write it in one message. The first line is the title, then details for the agent.',
    newTags: '<i>Tags can go first: [shard] [client] Title</i>',
    blockedReason: 'blocked by a human from Telegram',
    changed: 'The backlog has changed — here is a fresh list',
    readFailed: '🗺 <b>{{project}}</b>\nCould not read the backlog: {{error}}',
  },
  bot: {
    notLinked: 'The chat is not connected or Telegram control is turned off in the app settings.',
    foreign:
      '👋 This is the Autopilot bot, but this chat is not connected yet.\n\nOpen the app → <b>Settings → Telegram</b> → “Connect chat” and press “Start” in the window that opens.',
    controlOff: 'Telegram control is turned off in the app settings. Notifications keep coming.',
    notLinkedToast: 'The chat is not connected or control is turned off',
    fileFailed: '📎 Could not get the file: {{error}}',
    noFile: 'The message has no file',
    fileTooBig:
      'the file is larger than 20 MB, Telegram does not let bots download it. Attach it in the app window',
    badCode: 'The link code is outdated or wrong. Press “Connect chat” in the app again.',
  },
  events: {
    fallback: '→ <b>{{agent}}</b> continues',
    noFallback:
      'No fallbacks without a limit: the loop waits for the reset or stops, as configured',
    limit: '⏳ <b>{{project}}</b> · {{agent}} limit\n\n{{next}}\n<i>{{limit}}</i>',
    stopped: '⏹ <b>{{project}}</b> · loop stopped',
    project: 'Project',
  },
  mergeDrop:
    'Remove «{{title}}» from the merge queue?\n\nThe task becomes blocked, its work stays in branch <code>{{branch}}</code>: nothing is deleted.',
  skipSlot:
    'The iteration of slot {{slot}} is interrupted, its changes are rolled back, and the slot takes the next work.',
};
