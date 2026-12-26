// Настройки проекта: редакторы конфигурации, вкладки и разделы
export const editors = {
  profile: {
    task: {
      name: 'Task',
      about: 'The main work on a backlog task',
    },
    simple: {
      name: 'Simple task',
      about: 'Tasks with a tag that assigns this profile',
    },
    hard: {
      name: 'Hard task',
      about: 'The [hard] tag: architecture, an end to end feature across several parts',
    },
    plan: {
      name: 'Planning',
      about: 'When there are no open tasks and the agent writes new ones',
    },
    fix: {
      name: 'Fix',
      about: 'A short session after a failed check',
    },
    summary: {
      name: 'Report',
      about: 'A report summary on request: one short answer, the cheapest model is enough',
    },
  },
  tab: {
    project: 'Project',
    video: 'Video',
    parallel: 'Parallel',
    agents: 'Agents and models',
    work: 'How to work',
    budget: 'Time and money',
    git: 'Git and access',
    more: 'More',
  },
  section: {
    'video-style': {
      title: 'Style and format',
      about: 'What the channel makes, frame size and video length.',
      keywords: 'preset ads cartoon facts aspect 9:16 resolution fps length seconds',
    },
    'video-library': {
      title: 'Library',
      about: 'Characters, logo, product, footage, music: what the videos are made of.',
      keywords:
        'library materials upload images characters logo brand footage music voice font assets files',
    },
    'video-series': {
      title: 'Series and characters',
      about: 'Topics the agent plans episodes for, and recurring characters with references.',
      keywords: 'series topic rubric characters hero reference consistency tone audience language',
    },
    'video-generators': {
      title: 'Generators',
      about: 'Who draws pictures, clips, voice and music, and what it costs.',
      keywords: 'fal kling veo flux openai elevenlabs voice music image video price model',
    },
    'video-quality': {
      title: 'Quality review',
      about: 'Criteria a model checks frames of every render by.',
      keywords: 'criteria score bar frames review quality',
    },
    'video-publish': {
      title: 'Publishing',
      about: 'Approval, channels, schedule and hashtags.',
      keywords:
        'youtube tiktok instagram reels shorts channel schedule time hashtags approve auto private',
    },
    'video-budget': {
      title: 'Generation budget',
      about: 'Money limits for generation per episode and per day.',
      keywords: 'budget money cost limit usd day episode',
    },
    general: {
      title: 'Project',
      about: 'The name, idea and goals go into the prompts.',
      keywords: 'name idea goals quality bar working folder generate ai',
    },
    repos: {
      title: 'Repositories and checks',
      about:
        'After every iteration the loop checks the repositories with new commits: libraries first, then applications.',
      keywords: 'tsc lint eslint tests check command ratchet rebuild rollback library application',
    },
    mode: {
      title: 'Work mode',
      about:
        'How you want to work with the loop and how much to spend. A work style sets who adds tasks and what you check; a spending mode sets models and saving thresholds.',
      keywords:
        'preset economy quality balanced cheap expensive style autopilot together control human check',
    },
    docs: {
      title: 'Project document',
      about:
        'Every few tasks a separate iteration checks the documentation against the code, so any next session and any agent starts with a correct picture.',
      keywords: 'claude.md agents.md readme documentation optimize',
    },
    'agent-kind': {
      title: 'Agent',
      about: 'Who does the tasks and who replaces it on a subscription limit.',
      keywords: 'claude codex opencode custom cli fallback queue subscription limit',
    },
    models: {
      title: 'Models',
      about: 'Model and effort per session kind.',
      keywords: 'opus sonnet haiku effort planning fix report',
    },
    browser: {
      title: 'Browser',
      about:
        'Claude in Chrome for checking the interface: who gets it and whether the extension is connected right now.',
      keywords: 'chrome --chrome extension not connected check browser ui',
    },
    tags: {
      title: 'Task tags',
      about:
        'A tag at the start of a task, for example [ui], changes the profile, the model of any agent in the queue or turns on the browser.',
      keywords: 'ui sonnet simple tag label',
    },
    subagents: {
      title: 'Subagents',
      about:
        'Helpers the agent hands part of a task to: review, search, tests. The model is set separately for each agent in the queue.',
      keywords: 'helper role tools',
    },
    agent: {
      title: 'Agent environment',
      about: 'Environment variables and extra CLI arguments of the agent.',
      keywords: 'env environment variables arguments cli',
    },
    workflow: {
      title: 'Finishing, acceptance and tasks',
      about:
        'Whether to finish a feature in all layers, how much content to add, who accepts it (a product manager with requirements, tech review) and who creates new tasks.',
      keywords:
        'acceptance accepter product manager pm requirements tech review returns rounds rework delivery reference criteria aspects ui quality whole feature end to end client window interface content layers do not jump empty backlog stop planning do not add tasks scope scenario flow live by code strictness blocking threshold tech review rules repeat round creates tasks pm plans',
    },
    'code-review': {
      title: 'Code review',
      about:
        'An independent reviewer looks for defects in the loop commits every few iterations; the loop fixes what it finds first.',
      keywords: 'reviewer findings critical major minor how often',
    },
    'human-check': {
      title: 'Human check',
      about:
        'A finished task waits for your decision: accept it or return it with a note. For marked tasks or for all',
      keywords: 'check approve approval review human accept return wait stop confirm',
    },
    focus: {
      title: 'Task focus',
      about:
        'Which tasks the agent creates by itself when planning. It does tasks already in the backlog as they are.',
      keywords: 'new features polishing reliability security performance',
    },
    review: {
      title: 'Backlog review',
      about:
        'A cheap model checks the tasks the agent created against the focus, blocked tasks and your rules.',
      keywords: 'new tasks reject blocked review rules',
    },
    memory: {
      title: 'Loop memory',
      about:
        'The agent appends to decisions.md and analysis.md every iteration: the loop moves older entries to the archive by itself.',
      keywords: 'decisions analysis archive compaction analyses',
    },
    limits: {
      title: 'Limits and schedule',
      about: 'How much the loop may spend and when to work.',
      keywords:
        'schedule night weekdays budget iterations cost charging battery subscription limit',
    },
    loop: {
      title: 'Loop',
      about: 'Timeouts, pauses, fixes, saving thresholds, branch push and sleep.',
      keywords:
        'timeout pause fixes failures in a row sleep compaction silence quiet warnings session cost',
    },
    branch: {
      title: 'Branches, commits, push and merge',
      about:
        'Where the loop commits, a branch per task, commit rules and whether the agent may push and merge into the main branches.',
      keywords:
        'branch prefix push merge main master send task feat fix conventional commits commits wishes pattern',
    },
    protected: {
      title: 'Forbidden files',
      about: 'Paths agents do not change or do not touch at all. No bans by default.',
      keywords: 'ban files .env secrets access',
    },
    variables: {
      title: 'Prompt variables',
      about: 'Your own {{name}} placeholders for the task and fix prompts.',
      keywords: 'prompt template placeholder variable',
    },
    copy: {
      title: 'Copy from a project',
      about: 'Take the models, loop, tags or agent from another project.',
      keywords: 'copy another project template',
    },
    danger: {
      title: 'Detach and delete',
      about: 'Remove the project from the app or delete its loop data.',
      keywords: 'delete detach trash',
    },
    'parallel-copies': {
      title: 'Repository copies',
      about: 'What each copy takes from the project and how it is prepared before its first task',
      keywords: 'node_modules dependencies clone setup npm ci build copies worktree disk space',
    },
    'parallel-app': {
      title: 'App and ports',
      about: 'The browser and the running app one slot at a time, ports of slots',
      keywords: 'browser app server ports dev server api launch queue live',
    },
    'parallel-exclusive': {
      title: 'Tasks that run alone',
      about: 'Tags of tasks that do not share time with neighbours: migrations, a shared database',
      keywords: 'exclusive solo alone migrations database tags',
    },
    parallel: {
      title: 'Slots and merging',
      about:
        'How many tasks to do at once, each in its own copy of the repositories, and how finished branches merge one at a time',
      keywords:
        'parallel slots worktree copies merge queue rebase ports concurrent agents at once exclusive node_modules dependencies clone',
    },
  },
  screen: {
    nothing: 'Nothing to configure',
    broken:
      'The project configuration cannot be read: {{error}}. Fix the file {{path}}/config.json by hand.',
    search: 'Find a setting: browser, schedule, review…',
    searchLabel: 'Search settings',
    found: 'Sections found: {{count}}',
    nothingFound: 'Nothing found',
    groups: 'Settings groups',
    sections: 'Tab sections',
    menuWidth: 'Settings menu width',
    running: 'The loop is running',
    runningAbout: 'Saved settings are picked up from the next iteration.',
    resetTitle: 'Put the default values into the draft',
    reset: 'Default',
    detachAbout:
      '<b>Detach</b> — the project disappears from the app together with the iteration history, reports and analytics. The .autopilot folder with the backlog, prompts, memory and logs stays on disk: the project can be attached again.',
    purgeAbout:
      '<b>Delete all data</b> — the same, plus the .autopilot folder goes to the trash. Repository code, commits and loop branches are not touched.',
    stopFirst: 'Stop the project loop first.',
    detach: 'Detach the project',
    purge: 'Delete all project data',
    file: 'Settings file: <path>{{path}}/config.json</path> · <prompts>prompts</prompts>',
    unsaved: 'There are unsaved changes',
    discard: 'Discard',
    save: 'Save settings',
    purgeTitle: 'Delete all data of “{{name}}”?',
    detachTitle: 'Detach “{{name}}”?',
    purgeConfirm: 'Delete the data',
    detachConfirm: 'Detach',
    purgeConfirmAbout:
      'The iteration history, reports and journal are deleted from the app for good. The folder <path>{{path}}</path> with the backlog, prompts, memory and logs goes to the trash — it can be restored from there. Repository code and branches stay.',
    detachConfirmAbout:
      'The iteration history is deleted from the app. The files in {{path}} stay.',
    invalid: 'Will not save: {{issue}}',
  },
  delivery: {
    iterative: {
      title: 'Task by task',
      about: 'The agent does a task as written and takes the next one in backlog order',
    },
    complete: {
      title: 'Finish to the end',
      about:
        'A feature counts as done only when all the layers below are done. Unfinished work becomes the next tasks, the agent does not jump to other features',
    },
  },
  planEdits: {
    none: {
      title: 'Hands off',
      about: 'Only adds new tasks. You or the chat change the order of existing ones',
    },
    order: {
      title: 'Order',
      about: 'Sets “after” and “runs alone” and reorders tasks. Does not change texts or tags',
    },
    all: {
      title: 'Order and texts',
      about: 'Also edits the title, description and tags of existing tasks',
    },
  },
  newTasks: {
    agent: {
      title: 'The agent creates them',
      about:
        'It adds tasks while working, and on an empty backlog plans new ones by the project idea and goals',
    },
    pm: {
      title: 'Product manager',
      about:
        'Plans on an empty backlog by the project goal and reference. The agent only splits the current task into parts',
    },
    human: {
      title: 'Only my tasks',
      about:
        'The agent only splits the current task into parts. The backlog runs empty — the loop stops and does not invent work',
    },
  },
  pmScope: {
    task: {
      title: 'What was done in the task',
      about:
        'Its requirements and its code. What existed before the task and did not change is not judged',
    },
    flow: {
      title: 'The whole scenario',
      about:
        'Goes through the feature from entry to result, together with the old parts: returns what is broken in the scenario, even if the task did not touch it',
    },
  },
  pmCheck: {
    auto: {
      title: 'However it works out',
      about: 'Tasks with a browser tag live in it, the rest by code',
    },
    code: {
      title: 'By code',
      about: 'Without starting the app or the browser: cheaper and faster',
    },
    live: {
      title: 'Live only',
      about:
        'Tasks with a browser tag are clicked through without fail: if it could not, it does not accept. The rest by code',
    },
  },
  pmStrictness: {
    complete: {
      title: 'Everything missing',
      about: 'Returns everything missing by the requirements, layers and aspects',
    },
    blocking: {
      title: 'Blocking only',
      about: 'Broken requirements and breakages. Notes small flaws and accepts',
    },
  },
  techScope: {
    round: {
      title: 'New commits only',
      about: 'In a repeat round looks at the fixes since the previous round',
    },
    task: {
      title: 'All the task code',
      about:
        'Every round from the start of the task: more expensive, but sees how the fixes fit the rest',
    },
  },
  browser: {
    tagged: {
      title: 'By tags',
      about: 'For tasks with a tag that turns on the browser, for example [ui]',
    },
    always: {
      title: 'Always',
      about:
        'For every task and fix. Sessions cost a bit more: browser tool descriptions in every request',
    },
    never: {
      title: 'Never',
      about: 'Not even for tagged tasks: checks by commands only',
    },
  },
  contentAbout: {
    none: 'Mechanics and empty states only',
    sample: 'A few examples to try by hand',
    full: 'Everything users need, within reason',
  },
  wf: {
    planEdits: 'Planning edits of existing tasks',
    planEditsHint:
      'What the agent or product manager may change in tasks already in the backlog while planning. Only you delete tasks; rolling back a planning iteration undoes its edits.',
    remove: 'Remove “{{item}}”',
    addTo: '{{label}}: add',
    inherit: 'As in “Code review” — {{severity}}',
    pmNeeded: 'Needs a product manager: the “Finish to the end” mode and the acceptance role',
    notConnected: 'Not connected: {{detail}}',
    browserAbout:
      'Loop sessions run Claude Code with the <code>--chrome</code> flag. The browser works only if Chrome is open, the Claude in Chrome extension is installed and signed in to the same claude.ai account as Claude Code.',
    acceptanceAbout:
      'When all subtasks are closed, the enabled roles check the task: first the tech reviewer, then the product manager. What is missing returns as subtasks of the same task. Both roles off — the task counts as done right away.',
    returnsAbout:
      'Each role has its own return counter: technical rework does not eat the product manager’s rounds. When the tech reviewer runs out of rounds, the product manager decides on its remarks; when the product manager runs out, the task goes to blocked with the reason, and the loop moves on to the next one.',
    pmOff: 'The product manager is off: until it is on, tasks come from the agent.',
    pmPlans:
      'The product manager plans with its own model when the backlog runs empty, and on the “Plan tasks” button. The agent only splits the current task into parts and writes ideas to analysis.md — the product manager will read them.',
    humanNote:
      'Code review and acceptance still put what they find into the backlog, if enabled. The “Plan tasks” button works too: that is your decision.',
    claudeOnly: 'Only Claude Code has the browser: it is not in the project agent queue.',
    add: 'Add',
    reset: 'Reset to default',
    returns: 'Returns for rework',
    returnsHint:
      'How many times it can return one task as subtasks. 0 — hands what it did not accept straight to a human',
    delivery: 'How to do tasks',
    done: 'What “done” means',
    doneHint:
      'Layers the agent finishes for every feature. It skips the ones that do not apply: a library has no window',
    layers: 'Layers',
    layersPlaceholder: 'For example: sounds and animations, localization, journal logging',
    content: 'Content',
    contentHint:
      'How much content and data the agent adds to a feature. “Not needed” — mechanics only',
    acceptance: 'Feature acceptance',
    pm: 'Product manager',
    pmAbout:
      'Before the first line of code it checks the task against the project goal and reference, writes verifiable requirements and splits it into subtasks (or rejects it). When the subtasks are closed, it decides whether the task is ready. Two sessions per task plus one per return',
    pmScope: 'What it checks on delivery',
    pmScopeLabel: 'What the product manager checks',
    pmCheck: 'How it checks',
    browserOff: 'The browser is off in the project: every task is checked by code',
    browserOn: 'The browser is Claude in Chrome, set up in the “Browser” section',
    pmCheckLabel: 'How the product manager checks',
    returnsWhat: 'What it returns',
    pmStrictnessLabel: 'What the product manager returns',
    aspects: 'Quality aspects',
    aspectsHint:
      'The product manager judges each one: interface, logic, reliability — what matters in this project',
    aspectsLabel: 'Aspects',
    aspectsPlaceholder: 'For example: keyboard accessibility, mobile layout',
    criteria: 'Reference and criteria',
    criteriaHint:
      'What to compare with and what is required: the original you reproduce, mockups, specs, documentation paths. Empty — only layers and aspects',
    criteriaPlaceholder:
      'For example: compare with the mockups in docs/design and the behavior in docs/spec.md; the window must open from the main menu',
    pmModels: 'Product manager models by queue',
    pmRole: 'product manager',
    pmFirst: 'works first',
    tech: 'Task tech review',
    techAbout:
      'Looks only at the task commits. While it finds important issues, the product manager does not spend a session',
    techRound: 'Repeat round',
    techRoundLabel: 'What the tech reviewer looks at in a repeat round',
    techSeverityHint: 'Findings below the threshold stay in the report and do not return the task',
    techRules: 'Own tech review rules',
    techRulesHint:
      'Added to the “Code review” rules, not replacing them. For example: do not demand tests in a task',
    inherited: 'as in “Code review”',
    techModels: 'Tech reviewer models by queue',
    techRole: 'tech review',
    techFirst: 'checks first',
    newTasks: 'Who creates new tasks',
    browserWho: 'Who gets the browser',
    checkTitle: 'A short haiku session: less than a cent',
    check: 'Check',
    step1: 'Open Chrome (the loop does not start it).',
    step2: 'Click the Claude icon in the extensions bar and sign in with the same account.',
    step3: 'If the extension was just installed — restart Chrome and check again.',
  },
  agent: {
    claude: {
      name: 'Claude Code',
      about: 'The claude CLI: event stream, spending, the browser for tagged tasks',
    },
    codex: {
      name: 'Codex',
      about: 'The codex CLI by OpenAI: event stream and turns, does not report spending',
    },
    opencode: {
      name: 'OpenCode',
      about: 'The opencode CLI: any providers and free models, event stream and spending',
    },
    custom: {
      name: 'Custom CLI',
      about: 'Any command: prompt on stdin, answer on stdout',
    },
  },
  effort: {
    low: 'low',
    medium: 'medium',
    high: 'high',
    xhigh: 'very high',
    max: 'maximum',
  },
  checkKind: {
    command: 'Command',
    ratchet: 'Error baseline',
    progressive: 'Changed files only',
    video: 'Video render',
  },
  number: {
    iterationTimeoutMin: {
      label: 'Session timeout',
      hint: 'A longer session is interrupted',
      unit: 'min',
    },
    maxConsecutiveFails: {
      label: 'Failures in a row before stop',
      hint: 'Rollbacks and empty iterations',
      unit: 'pcs',
    },
    fixAttempts: {
      label: 'Fix attempts',
      hint: 'Short sessions after a failed check',
      unit: 'pcs',
    },
    idlePauseMin: {
      label: 'Pause after an empty iteration',
      hint: 'Usually a limit or a start error',
      unit: 'min',
    },
    failPauseSec: {
      label: 'Pause after a rollback',
      hint: 'Before the next attempt',
      unit: 'sec',
    },
    limitProbeMin: {
      label: 'Limit check',
      hint: 'How often to ask the model whether the limit is reset',
      unit: 'min',
    },
    autoCompactTokens: {
      label: 'Context compaction',
      hint: 'The window after which the CLI compacts the conversation',
      unit: 'tokens',
    },
    maxIterationsPerRun: {
      label: 'Run iteration limit',
      hint: 'On reaching it the loop stops by itself; 0 — no limit',
      unit: 'pcs',
    },
    maxCostPerRunUsd: {
      label: 'Run spending limit',
      hint: 'A sum from the CLI reports; 0 — no limit',
      unit: '$',
    },
    maxSessionCostUsd: {
      label: 'Single session cap',
      hint: 'Claude Code stops the session itself; 0 — no cap',
      unit: '$',
    },
    costAlertFactor: {
      label: 'Costly iteration',
      hint: 'How many times more expensive than usual to warn; 0 — do not watch',
      unit: '×',
    },
    durationAlertFactor: {
      label: 'Long iteration',
      hint: 'How many times longer than usual to warn; 0 — do not watch',
      unit: '×',
    },
    silenceAlertMin: {
      label: 'The agent is silent',
      hint: 'No events for this many minutes — a journal entry and a notification; 0 — do not watch',
      unit: 'min',
    },
    maxTaskRollbacks: {
      label: 'Task rollbacks before blocking',
      hint: 'The task is blocked, the loop takes the next one; 0 — the agent decides',
      unit: 'pcs',
    },
  },
  subagentTemplate: {
    reviewer: {
      description:
        'Before a commit: check fresh changes for bugs, races and project rule violations',
      prompt:
        'You are a reviewer. Read the changes (git diff), find logic errors, races, leaks and violations of the rules from the project document. Answer with a list of findings with a file and line, without code changes.',
    },
    explorer: {
      description:
        'Find where and how something works in the codebase without cluttering the main context',
      prompt:
        'You are a scout. Find the files and places related to the question and briefly explain how it works. Do not change code.',
    },
  },
  branchMode: {
    current: {
      title: 'To the current branches',
      about: 'The loop commits where the repositories are at launch',
    },
    run: {
      title: 'A branch per run',
      about: 'Quiet mode: a new branch with a prefix and a date, the main branches are untouched',
    },
    task: {
      title: 'A branch per task',
      about: 'Every backlog task in its own branch named by meaning: feat/…, fix/…',
    },
  },
  accounts: {
    title: 'Accounts (subscriptions)',
    about:
      'Several accounts of one agent. The first one is active; sign in to each with the CLI itself in its own folder. Use only your own accounts, within the provider terms.',
    name: 'Name',
    home: 'Login folder, e.g. ~/.claude-work',
    env: 'Variables, one KEY=value per line',
    active: 'active',
    makeActive: 'Make active',
    remove: 'Remove account',
    add: 'Add account',
    autoSwitch: 'Switch to the next account on a limit',
  },
  ce: {
    checking: 'Checking…',
    foundHere: 'Found on this computer',
    notFoundHere: 'Not found: a name in PATH or the full path',
    limitText: 'Limit text',
    limitTextHint:
      'A regular expression over the last output and stderr lines, for example rate limit|quota exceeded',
    badRegex: 'Invalid regular expression',
    limitCodes: 'Limit exit codes',
    limitCodesHint: 'Space separated; empty — the code is ignored',
    limitCodesError: 'Codes are integers from 1 to 255',
    fromLibrary: 'From the library',
    fromLibraryHint:
      'Custom agents from the app settings: the name, command and arguments are copied into the project',
    manual: 'By hand',
    name: 'Name',
    nameHint: 'In the journal and notifications',
    command: 'Command',
    args: 'Arguments',
    argsHint: 'Space separated; placeholders {model}, {effort}, {cwd}. The prompt comes on stdin',
    fallbacks: 'Fallback agents on a limit',
    makeMain: 'Make main',
    earlier: 'Earlier in the queue',
    later: 'Later in the queue',
    extraArgs: 'Extra arguments',
    extraArgsHint:
      'Space separated, only for this agent: one CLI’s flags are not understood by another',
    addFallback: 'Add a fallback agent',
    limitReturn: 'Return to the agent after a limit',
    limitReturnHint:
      'What to do with the agent that hit the limit while the next one leads the work',
    stay: 'Do not return until the end of the run',
    agent: 'Agent',
    notFoundAgent: 'Not found on this computer — the CLI path is in the app settings',
    title: 'Name',
    idea: 'Project idea',
    goals: 'Goals and quality bar',
    workDir: 'Agent working folder',
    workDirHint: 'Where the session starts; the other repositories are attached to it.',
    projectRoot: 'project root',
    pickRepo: 'A repository folder inside the project',
    addRepo: 'Add a repository',
    path: 'Path from the root',
    role: 'Role',
    app: 'application',
    lib: 'library',
    rebuild: 'Rebuild after a rollback',
    rebuildHint:
      'The library build is not in git: after a rollback it is rebuilt so consumers do not see rolled back types.',
    checks: 'Checks after an iteration',
    noChecks: 'Without checks the loop accepts any commit in this repository.',
    addCheck: 'Add a check',
    checkKind: 'Check kind',
    checkName: 'Check name',
    errorPattern: 'Error pattern',
    fullCommand: 'Full command',
    filesCommand: 'Command for files',
    globs: 'File masks',
    removeCheck: 'Remove the check',
    effortInName: 'The reasoning level is a model name variant: provider/model#high',
    tag: 'Tag',
    profile: 'Model profile',
    profileKeep: 'the task profile does not change',
    addTag: 'Add a tag',
    schedule: 'Work on a schedule',
    scheduleAbout:
      'Outside the window the loop waits for it to start. The window may cross midnight',
    weekdays: 'Weekdays',
    power: 'Wait for charging',
    powerAbout: 'On battery no new iteration starts; the current one finishes',
    stopOnLimit: 'Stop on a subscription limit',
    docsScope: 'Which documentation to keep',
    docsFilesHint:
      'Paths from the root of each repository, patterns allowed: docs/*.md. CLAUDE.md is read by Claude Code, AGENTS.md by Codex and most agents',
    optimize: 'Optimize',
    optimizeAbout:
      'Remove repetition between files and outdated text, keep it short: every session reads the documentation, extra text costs tokens',
    docsCheck: 'Check against code',
    branchWhere: 'Where the loop commits',
    commitRules: 'Wishes for commits and branches',
    commitRulesHint:
      'In your own words: message format, language, verbs, scope, what is not allowed. Goes into the prompt of every session that commits. Empty — the agent commits as it is used to',
    commitRulesPlaceholder:
      'For example: description in English, no hyphenated words; scope is the module name; do not add Co-Authored-By',
    pushMerge: 'Push and merge',
    pushBranch: 'The loop pushes branches after a run',
    pushBranchAbout:
      'git push -u origin in repositories with origin when the loop stops: the run branch or the task branches',
    pushBranches: 'Which branches go',
    pushSet: {
      run: {
        title: 'Run branch',
        about: 'One shared branch with all tasks. Task branches stay local',
      },
      tasks: {
        title: 'Task branches',
        about:
          'Each task in its own branch — for example a PR per task. The run branch stays local',
      },
      both: { title: 'Both', about: 'The shared branch and the task branches' },
    },
    agentPush: 'The agent may push itself',
    agentPushAbout:
      'git push and gh pr create. Off: the command is cut off for any agent, the session goes on',
    coAuthor: 'The agent signs as co-author',
    coAuthorAbout:
      'A Co-Authored-By line in the agent’s commits. Off: commits are in your name only',
    trailer: 'Autopilot mark in commits',
    trailerAbout:
      'The loop appends “{{trailer}}” to the message of accepted commits. The author and the changes stay the same; GitHub shows that the autopilot did the work.',
    agentMerge: 'The agent may merge into main and master',
    agentMergeAbout:
      'git merge, switching to main or master, gh pr merge. Off: the command is cut off for any agent',
    branchPrefix: 'Branch prefix',
    badPrefix:
      'git will not accept such a prefix: keep latin letters, digits, . _ - and / between words',
    branchPattern: 'Branch name pattern',
    branchPatternHint:
      '{type} is the change kind (feat, fix, refactor…), {slug} is a short latin task name. The product manager suggests the name, without it — from tags and the task title',
    badPattern: '{slug} is required; the rest is latin letters, digits, . _ - and /',
    branchBase: 'What the task branch grows from',
    branchBaseHint:
      'Tasks often build on the code of previous ones: from the previous task’s branch the next one sees it',
    branchStack: 'From the previous task’s branch (stacked)',
    branchStart: 'From the branch the repository was on at launch',
    noSleep: 'Keep the computer awake',
    noSleepAbout: 'While the loop is running',
    banned: 'Banned commands',
    bannedHint:
      'One regular expression per line, matched against the agent command. The loop stops a matching command and explains the ban to the agent',
    env: 'Session environment variables',
    variable: 'Variable',
    value: 'Value',
    removeVariable: 'Remove the variable',
    addVariable: 'Add a variable',
    cliArgs: 'Extra CLI arguments',
    cliArgsHint: 'One per line, passed to claude as is',
    humanTasks: 'Tasks come from you: the review works only on tasks of a “Plan tasks” session.',
    backlogReview: 'Review new tasks',
    reviewFocus: 'Check against the task focus',
    reviewFocusOn: 'Tasks of disabled kinds are rejected',
    reviewFocusAll: 'All kinds are in focus now: nothing to check against',
    reviewBlocked: 'Check against blocked tasks',
    reviewBlockedAbout: 'Tasks about what was already rejected or postponed are rejected',
    rejected: 'Rejected tasks',
    rejectBlock: 'Block with the reason',
    rejectFlag: 'Keep, only warn',
    ownRules: 'Own rules',
    ownRulesHint:
      'What the agent must not create, in your own words. For example: no documentation tasks',
    asPlanning: 'as in planning',
    ifLimit: 'if the previous ones hit the limit',
    autoReview: 'Review automatically',
    howOften: 'How often',
    howOftenHint: 'Once per this many iterations with commits',
    firstReviewer: 'First reviewer',
    reviewersQueue:
      'The other agents in the queue review in order if the previous one hit the limit',
    reviewersSingle:
      'There is one agent in the queue: add a fallback from another provider so an independent model does the review',
    reviewModels: 'Review models by queue',
    reviewRole: 'review',
    reviewFirst: 'reviews first',
    findingTasks: 'Tasks from findings',
    findingTasksHint:
      'Findings below the threshold stay only in the review report (logs/review-NNN.json)',
    reviewRules: 'Own review rules',
    reviewRulesHint:
      'What to watch especially and what not to count as a defect. For example: check migrations and indexes',
    latin: 'latin letters and hyphen',
    when: 'When to call',
    whenHint: 'By this description the agent decides whether to hand the work to the subagent',
    prompt: 'Instructions',
    tools: 'Tools',
    toolsHint:
      'Space separated, for example Read Grep Bash; empty — all agent tools. Works with Claude',
    asSession: 'as the session',
    addSubagent: 'Add a subagent',
    noWrite: 'do not change',
    noAccess: 'do not touch at all (not even read)',
    addPath: 'Add a path',
    archive: 'Archive the loop memory',
    fallbackN: 'Fallback {{number}}',
    fallbackAgent: 'Fallback agent {{number}}',
    notFoundSuffix: ' — not found',
    removeFallback: 'Remove fallback {{number}}',
    fallbackMissing:
      '{{agent}} is not found on this computer: on a limit the queue cannot start it, and the loop does not start. Set the path in the app settings or choose another agent.',
    fallbackArgs: 'Arguments of fallback {{number}}',
    probe: 'Try again every {{minutes}} min',
    ideaContent: 'Channel idea',
    ideaContentHint:
      'What the videos are about, for whom, format, tone, characters. The agent plans episodes by it ({{idea}}).',
    ideaContentPlaceholder:
      'Short 20–40 s cartoons about Byte, a programmer cat who gets into silly situations at work. For developers 20–35, recognizable humor, a punchline at the end.',
    goalsContent: 'Goals and what makes a good video',
    goalsContentHint:
      'Videos per day and platforms, what a good video is, what is forbidden ({{goals}}).',
    goalsContentPlaceholder:
      '3 videos a day on Shorts and TikTok. A good video: a hook in 2 seconds, the character is recognizable in every frame, large readable text, up to 40 s. Forbidden: real people, brands, politics.',
    ideaHint:
      'What we build and for whom. Goes into the prompt as {{idea}}: the agent relies on it when planning.',
    goalsHint: 'Where we are heading and what counts as done. The {{goals}} placeholder.',
    repoLegend: 'Repository {{name}}',
    remove: 'Remove {{name}}',
    checkN: 'check {{number}}',
    effortInNameShort: 'effort is in the name: #high',
    modelOf: 'Model: {{profile}}',
    effortOf: 'Effort: {{profile}}',
    profileOption: 'profile “{{profile}}”',
    browser: 'browser',
    browserClaudeOnly: 'browser (Claude only)',
    removeTag: 'Remove tag {{tag}}',
    tagModels:
      'Model per queue agent. Empty — the agent takes the model of the “{{profile}}” profile from its own settings',
    main: ' · main',
    fallbackPosition: ' · fallback {{number}}',
    tagModel: 'Tag {{tag}} model: {{agent}}',
    tagEffort: 'Tag {{tag}} effort: {{agent}}',
    newTag: 'tag',
    from: 'from',
    to: 'to',
    stopOnLimitFallbacks:
      'When the limit runs out for all agents in the queue, the loop finishes the run instead of waiting for the reset. Uncommitted changes stay in the working folders',
    stopOnLimitSingle:
      'The loop finishes the run instead of waiting for the reset. Uncommitted changes stay in the working folders: on the next run they can be finished or moved to stash',
    docsAuto: {
      title: 'The agent finds them',
      about:
        'Agent files at the root and in subfolders, README, docs/ and the like. The files below are required',
    },
    docsListed: {
      title: 'Only the list',
      about: 'The agent touches only the files below and does not change other documentation',
    },
    requiredFiles: 'Required files',
    files: 'Files',
    removeFile: 'Remove {{file}}',
    docsEvery:
      'After every {{count}} tasks with commits — a separate “Docs” iteration in “Progress”: the agent fixes what is outdated and adds what is new in a separate docs commit',
    docsNever: 'Do not check: the agent edits documentation only on its own',
    every: 'every',
    tasksOff: 'tasks · 0 — off',
    examplePrefix:
      'For example: <code>{{example}}</code>, rollbacks — <code>{{example}}-failed-N</code>',
    example: 'For example: <code>{{example}}</code>',
    badPatterns: 'Invalid patterns: {{patterns}}',
    backlogReviewAbout:
      'After an iteration that added tasks, the “Report” profile model ({{model}}) checks them. Costs cents',
    roleModel: 'Model ({{role}}) {{agent}}',
    roleEffort: 'Effort ({{role}}) {{agent}}',
    now: 'Now:',
    onLimit: ' → on a limit ',
    autoReviewAbout:
      'Every {{count}} iterations with commits — a separate review iteration. A manual review always runs with the “Review” button in the project header, even when the automatic one is off',
    reviewWhat:
      '<b>What is reviewed.</b> The new commits of each repository — the ones no reviewer has seen yet. After a review the loop marks up to which commit everything is checked, and the next review starts from there. The first review takes the branch commits since the fork from main; if the work goes right in main, the first review checks the whole repository. A manual review can also run over the whole project.',
    reviewNext:
      '<b>What comes next.</b> The reviewer does not edit code: its changes are rolled back. Findings at or above the threshold become [review] tasks at the top of the backlog, and the loop fixes them first.',
    autoReviewer: 'Auto — an agent from a different provider than the main one',
    autoNow: ' (now {{agent}})',
    mainAgent: ' — the main project agent',
    fallbackNumber: ' — fallback #{{number}}',
    removeSubagent: 'Remove subagent {{name}}',
    promptRole: ' · role in the prompt',
    subagentModel: 'Subagent {{name}} model: {{agent}}',
    pathN: 'Path {{number}}',
    banFor: 'Ban for {{pattern}}',
    removeBan: 'Remove the ban {{pattern}}',
    archiveOn:
      'decisions.md or analysis.md larger than ≈{{limit}} tokens after an iteration hands older entries to .autopilot/archive — no model and no losses; the agent searches there',
    archiveOff:
      'Do not archive: the files grow until you move entries with the button on the “Files and prompts” tab',
    fromLimit: 'from',
    tokensOff: 'tokens · 0 — do not archive',
    libraryNote:
      'A CLI you often need can be saved to the library: App settings → Custom agents. Then it is chosen here from one list.',
    fallbacksAbout:
      'The subscription ran out — the session continues with the next agent in the queue with the model of the same profile until the limit resets',
    ratchetAbout:
      'The number of pattern matches in the output must not grow; after a successful iteration the baseline goes down.',
    renderCommand: 'Render command, {slug} is the episode',
    renderOutput: 'Rendered file, {slug} is the episode',
    videoAbout:
      'Renders the episodes changed by the iteration, checks size and length and has a model score the frames by the quality criteria.',
    progressiveAbout:
      'While the full command is red, only the iteration files matching the masks are checked; once green, it is checked in full.',
    pmTasks:
      'Tasks come from the product manager, who checks them against the project goal itself, and the agent does not create new ones: no review is needed. It starts working if you choose “The agent creates them” in “Finishing, acceptance and tasks”.',
    subagentModels: 'Model per queue agent. Empty — the model the session runs on',
    noNative: 'has no subagents of its own — does it itself',
    protectedAbout:
      'The rule applies to all agents in the queue: an edit of a forbidden file — by a tool, a shell command or a commit — is undone by the loop after the session and reported in the journal. Claude Code also gets the ban in advance. The read ban works in advance only with Claude, other agents get it in the prompt.',
    protectedHint:
      'A path from the root of each repository, patterns * and **. Without a slash — in any folder: .env* covers all .env files.',
  },
  humanCheck: {
    howTitle: 'How does the check work?',
    how1: 'The agent finished a task (and acceptance approved it, if it is on). The task is marked “awaits check” and a notification comes.',
    how2: 'The “Waiting for your check” block is in Progress and the backlog, the decision is also in the task card. “Accept” closes the task for good.',
    how3: '“Return” — you write what to rework: the note becomes a subtask, the task is open again and first in the backlog.',
    how4: 'While a task waits, tasks “after” it are not taken. In the “Stop” mode the loop takes no new work at all.',
    scope: 'Which tasks I check',
    scopes: {
      marked: {
        title: 'Marked only',
        about:
          'Tasks with the “I check it” switch in the card (the [check] tag). The loop closes the rest itself',
      },
      all: { title: 'All tasks', about: 'Every finished task waits for your decision' },
    },
    wait: 'What the loop does while a task waits',
    waits: {
      dependents: {
        title: 'Goes on',
        about: 'Takes other tasks; only tasks “after” the unchecked one wait. Work does not stall',
      },
      loop: {
        title: 'Stops',
        about:
          'Takes no new work until you check. Finishes what it started. Full control, but without you work stops',
      },
    },
  },
  parallel: {
    how: {
      title: 'How do slots work?',
      slots1:
        'A slot is a standing worker with its own copy of all repositories (git worktree) in the app data folder. The copy is created once and is kept between runs.',
      slots2:
        'The slot takes the first ready backlog task no other slot took and switches its copy to the fresh run branch: it already holds everything merged so far.',
      slots3:
        'From that point the slot starts the task branch and carries the task to the end: requirements, subtasks, checks, acceptance.',
      slots4:
        'The finished branch joins the merge queue, and the slot at once takes the next task in the same copy — nothing is deleted or cloned again.',
      slots5:
        'The queue, in its own separate copy, merges branches one at a time into the run branch (not into main): it rebases, calls an agent on a conflict, runs the checks and fast forwards the branch.',
      slotsNote:
        'Example: slot 1 does “Payments”, slot 2 does “Cart”. “Cart” finishes first and merges; when slot 1 finishes “Payments”, the queue rebases it on top of “Cart” and checks them together.',
      copiesTitle: 'When is a copy prepared?',
      copies1:
        'The copy is created: folders from the project are cloned (node_modules and others), then the setup command runs.',
      copies2:
        'Before every task the copy switches to the fresh run branch. The code updates, while what is not in git (built dist, caches) stays as it was.',
      copies3:
        'With “Prepare before every task” the command runs here too — needed if it builds libraries other slots change.',
      copiesNote:
        'Only installing dependencies (npm ci) — the toggle can stay off. Building libraries that neighbouring repositories depend on — turn it on.',
      appTitle: 'Why a queue for the browser?',
      app1: 'A task with a browser tag or acceptance in the live app starts the project app: servers, the client, the browser.',
      app2: 'Usually the app runs on a shared database, queues and ports: two launches at once get in each other’s way.',
      app3: 'So such a session waits until another slot finishes its own, while the other slots keep writing code and running checks without a server.',
      app4: 'While the browser is busy, a free slot takes the first ready task that needs no browser. It does not take a browser task: two such tasks never run at once, it starts when the browser is free.',
      exclusiveTitle: 'How is this different from task order?',
      exclusive1:
        'A task with such a tag or the solo tag does not run next to others: when its turn comes, no new tasks are taken until the other slots finish.',
      exclusive2: 'Then it runs alone, and after it the slots work in parallel again.',
      exclusive3:
        'Order “after task X” (in the task card) says what comes first; a tag here says that nothing runs at the same time.',
    },
    singleNote: 'Only with two slots or more: choose them in “Slots and merging”.',
    refill: 'Refill a free slot through the product manager',
    refillAbout:
      'When ready tasks wait for the busy browser and a slot has nothing to take, it asks the product manager for up to two tasks without the browser, away from the running ones. Such tasks get the nobrowser tag. An empty answer pauses refills until some task leaves its slot. Works when the product manager creates tasks; every refill is one product manager session.',
    refillMax: 'Refills per run, at most',
    liveAlone: 'Browser and app — one slot at a time',
    liveAloneAbout:
      'A session that opens the browser (a task with a browser tag, acceptance in the live app) waits until another slot finishes its own. The other slots keep writing code. Needed when the project app runs on a shared database, queues and ports: two launches get in each other’s way. Turn it off only if each slot’s app is fully separate (its own ports below, its own database).',
    slots: 'Slots',
    slotsHint:
      '1 — the loop works in the project folders themselves, as before. 2 and more — each slot takes its own task in its own copy of the repositories (git worktree). Takes effect at the next start.',
    single:
      'With one slot there are no copies and no merge queue. Choose 2 or more slots to work on several tasks at once.',
    merge: 'Merging into the run branch',
    gate: {
      auto: 'Automatically',
      autoAbout: 'After green checks on the rebased branch',
      manual: 'After my approval',
      manualAbout: 'The branch is checked and waits for the Merge button in the app or Telegram',
    },
    mergeSafety:
      'Always, whatever the choice: branches merge one at a time into the loop’s run branch (never into main by themselves), each is rebased onto its fresh state and checked again on the result, and the run branch only moves forward, without merge commits. A conflict or a red check gets a short agent session; if that fails, the branch stays untouched and waits for you.',
    removeItem: 'Remove {{item}}',
    copyDirs: 'Folders from the project',
    copyDirsHint:
      'A new copy takes these folders of each repository from the project folder instead of installing them again: dependencies and build caches. On macOS and Linux files are cloned — almost instantly and without extra disk space. Links inside are copied as they are, so a link to a neighbouring repository leads to the neighbour within the same copy. Python virtual environments (.venv) store their own path — install them with the setup command.',
    setup: 'Preparing a copy',
    setupHint:
      'Runs in a new copy before its first task, after the folders from the project: installing what is missing, building libraries and the like. Ports of the slot are in its environment and in {port:name}. Copies are kept between runs, so this runs rarely.',
    setupEveryTask: 'Prepare before every task',
    setupEveryTaskAbout:
      'For projects where dependencies change often. Slower: the command runs before each task of the slot.',
    envAssistAbout:
      'Not sure what to write here? The agent looks at the project (docker-compose, .env, scripts) and suggests ports and commands — you see them before applying.',
    envTemplate: { compose: 'Template: Docker Compose', devServer: 'Template: npm dev server' },
    envStart: 'Start the slot environment',
    envStartHint:
      'The slot’s own servers on its ports: database and queue containers, API, client — from its copy, so the agent checks its own code, not the shared one. Runs at the start of a run in every slot and must return once everything is ready: containers with -d and --wait, background servers with the whole group’s output to a file: (cd app && npm start) > app.log 2>&1 &. The command’s environment has the slot ports (also {port:name}), the slot number AUTOPILOT_SLOT and its own docker compose project name COMPOSE_PROJECT_NAME: the slot’s compose gets its own containers by itself. Empty — servers are shared.',
    envStop: 'Stop the slot environment',
    envStopHint:
      'Runs at the end of a run in every slot where the environment was started. Servers left on the slot’s ports from its copy are stopped after it anyway.',
    ports: 'Ports',
    addPort: 'Add a port',
    portsHint:
      'Needed only if checks, preparation or the agent start a server (a dev server, an API, tests with a server): otherwise two slots take the same port. Checks without a server (tsc, eslint, a build) — leave it empty. Each slot gets its own port: the base port + step × slot number, a busy one is skipped; it is in the environment variable and in {port:name}. Example: name api, variable PORT, base 3000 — slot 1 gets PORT=3010, slot 2 PORT=3020, and the project server must listen on PORT.',
    portName: 'Name',
    portEnv: 'Variable',
    portBase: 'Base port',
    portSlots: 'In slots',
    removePort: 'Remove the port',
    portUse:
      'In check commands: {port:{{name}}}. The project must read the port from the variable (process.env.PORT), not hard code it.',
    portStep: 'Port step between slots',
    exclusive: 'Tasks that run alone',
    exclusiveHint:
      'Tasks with these tags never run alongside others: migrations, a shared database, global changes. While such a task waits or works, other slots take no new tasks.',
    copies: 'Copies of the repositories',
    copiesAbout:
      'Copies live in the app data and keep installed dependencies between runs. Deleting frees disk space; branches and commits stay.',
    copiesConfirm: 'Delete the copies?',
    copiesConfirmBody:
      'The copies of the repositories for parallel work will be deleted; the next run creates them again and prepares them. Branches and commits stay in the repositories.',
    copiesRemove: 'Delete copies',
    copiesRemoved_one: 'Deleted {{count}} copy',
    copiesRemoved_other: 'Deleted {{count}} copies',
  },
};
