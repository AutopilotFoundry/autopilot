// Короткие тексты для агента: задачи, которые приложение ставит в бэклог, ответы команд бэклога и поправки
export const agent = {
  review: {
    seeReview: 'see the review',
    commits: '. Commits: {{commits}}',
    rework: 'Rework iteration #{{number}} “{{title}}”: {{comment}}{{commits}}',
    finish:
      'Finish the work of iteration #{{number}} “{{title}}” from branch {{branch}}: carry over what is needed and fix the cause of the rollback ({{reason}}){{comment}}',
    revertAll:
      'Revert the commits of iteration #{{number}} ({{commits}}) with git revert{{reason}}',
    revertConflict:
      'Revert commit {{repo}} {{sha}} of iteration #{{number}}: git revert hit a conflict{{reason}}',
  },
  media: {
    generated:
      'Saved {{path}} (≈ {{cost}} USD). Use it in the composition with staticFile() and commit it.',
    released: 'Episode {{episode}} will go to {{channels}} once its render passes the loop checks.',
    releaseManual:
      'Publishing is manual in this project: the render of {{episode}} stays in the releases folder for the human.',
    releaseNoChannels:
      'No publishing channels are set up: the render of {{episode}} stays in the releases folder.',
    empty: 'No generated assets yet',
    budget:
      'Spent on the episode {{episode}} of {{maxEpisode}} USD, today {{day}} of {{maxDay}} USD',
  },
  gateway: {
    edited_one: 'Edited {{count}} task',
    edited_other: 'Edited {{count}} tasks',
    subtaskClosed: 'The subtask is already closed',
    doneNext: 'Marked. The next subtask comes in the next session: {{title}}',
    doneLast: 'Marked. That was the last subtask: acceptance will review the task',
    split:
      'Subtasks added: {{count}}, right after the current one. Commit what is done and mark it with done',
    blocked: 'The task is handed to a human. Finish the session',
    added: 'Tasks added to the end of the backlog: {{count}}\n{{list}}',
  },
  taskView: {
    task: 'Task: {{title}}',
    goal: 'Why: {{goal}}',
    requirements:
      'Product manager requirements (the task is accepted by them when all subtasks are closed):\n{{list}}',
    outOfScope: 'Excluded, do not do: {{list}}',
    subtasks: 'Subtasks:\n{{list}}',
    current: 'Current subtask — do only this one:\n{{title}}',
    nothing: 'Nothing found',
    refusalHuman: 'In this project new tasks come from a human',
    refusalPm: 'In this project new tasks come from the product manager',
    heading: '## Backlog — the autopilot task command',
    done: 'autopilot task done "what was done, briefly"  — the subtask is done and committed; required at the end of the session',
    split:
      "autopilot task split <<'EOF'                — the subtask is bigger than one session: the parts go right after it,",
    splitTail:
      '[{"title":"…","body":"…"}]                     commit what is done and mark it with done',
    block:
      'autopilot task block "why"                  — cannot be done without breaking the requirements: the task goes to a human',
    add: "autopilot task add <<'EOF'                  — a new task at the end of the backlog (only within the project focus)",
    edit: "autopilot task edit <<'EOF'                 — edit existing open tasks (id — the #number from list)",
    editOrder:
      'after — tasks to take this one after (replaces the order, [] — no order); solo — run alone with parallel slots; position — place from 1. Tasks cannot be deleted',
    editAll:
      'after — tasks to take this one after (replaces the order, [] — no order); solo — run alone with parallel slots; position — place from 1; title, body, tags — texts and tags (tags replace all). Tasks cannot be deleted',
    search:
      'autopilot task search "words"              — done and blocked work from before: check it before new work',
    list: 'autopilot task list                         — open tasks, briefly',
    show: 'autopilot task show                         — the current task in full',
    refused: '{{refusal}}: add is unavailable.',
    addAfter:
      '"after" — tasks that must be done first (id or exact title; "prev" — the previous task of this list): an audit, then the fixes it finds',
    after: 'Done before this task (its results are your context):\n{{list}}',
  },
  ban: {
    git: 'Command “{{command}}” was stopped: in this project a human decides on pushing and merging into the main branches. Do not do it with this command or any other. Commit to the current branch and continue the task.',
    pattern:
      'Command “{{command}}” is banned by a project rule (pattern `{{pattern}}`) and was stopped. Do not run it or anything like it, continue the task without it.',
  },
  attachments:
    '\nThe human’s attachments — open them and take them into account (view images with the file read tool):\n{{list}}',
  probe: 'Answer with one word: ok',
  browserProbe:
    'Call mcp__claude-in-chrome__tabs_context_mcp once. If the call succeeded, answer exactly CONNECTED. Otherwise answer ERROR: and the exact text of the tool error.',
};
