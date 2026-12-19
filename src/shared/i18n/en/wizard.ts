// Мастер нового проекта
export const wizard = {
  folderAbout:
    'The root is a git repository or a folder holding several project repositories. The loop files appear in it in the .autopilot folder and do not get into git.',
  hintFolder1:
    'Choose the project folder. If it has several repositories, for example a server and a client, choose their common parent folder: the agent works in all of them at once.',
  hintFolder2:
    'The project code does not change until you run the loop. Every run works in a separate branch, so main stays untouched.',
  attachAbout: 'Found .autopilot/config.json: the project can be attached as is.',
  noRepos:
    'Neither the folder itself nor the folders one level below are git repositories. Run git init or choose another folder.',
  hintIdea1:
    'Idea: what the product is and for whom, in a couple of paragraphs. Goals: where to move now, one point per line.',
  hintIdea2:
    'When the backlog runs out of tasks, the agent comes up with new ones from these fields. The more specific the goals, the more precise the tasks. You can adjust them at any time.',
  reposAbout:
    'After every iteration the loop runs checks in the repositories with new commits. A failed check means a short fix, then a rollback. The checks are picked from the scripts and configs, adjust them to the project.',
  hintRepos1:
    'Checks decide whether to accept the agent’s work: build, types, linter, tests. A failed check — the agent tries to fix it, if that fails the iteration is rolled back.',
  hintRepos2:
    'We picked checks from the project scripts. Keep the ones that pass on the current code: if a check is already red, choose the “Error baseline” or “Changed files only” kind to measure only new errors.',
  agentAbout: 'Who does the tasks. The loop, checks and rollbacks are the same for any agent.',
  hintAgent:
    'Choose a CLI that is already installed and signed in to your account. Claude Code reports spending and can work with the browser, Codex works with an OpenAI subscription, OpenCode connects any providers and free models.',
  hintFallbacks1:
    'The subscription ran out in the middle of the night — the loop waits for the reset. Add fallback agents: on a limit the work continues right away with the next one in the queue, with the model of the same profile.',
  hintFallbacks2:
    'Change the order with the arrows, and “Make main” swaps agents together with their models.',
  hintModels1:
    'Each kind of work runs on its own model: a strong one for complex tasks, a simpler one for fixing and planning, the cheapest one for the report summary.',
  hintModels2:
    'The defaults suit most projects. The model field is free: enter any name the CLI understands.',
  tagsAbout:
    'A tag at the start of a backlog task, for example “- [ ] [ui] …”, changes the profile, the model of any agent in the queue or turns on the browser.',
  hintTags1:
    'Write “- [ ] [ui] Fix the header” in the backlog, and the task gets what is assigned to the [ui] tag: another model profile or the browser to check the interface.',
  hintTags2:
    'A tag profile applies to the whole agent queue. If some agent needs its own model for the tag, enter it in that agent’s row; an empty field keeps the profile model.',
  hintPrompts1:
    'The prompt template already works, you can leave it as is. Add your project rules at the end: code style, bans, where not to go.',
  hintPrompts2:
    'The backlog can stay empty: on the first run the agent drafts tasks by the idea and goals itself. After creating the project press “Run the loop”.',
  firstTasksAbout:
    'Can stay empty: on the first run the agent plans tasks by the idea and goals itself.',
  placeTitle: 'Where to put the project',
  placeHere: 'This folder',
  placeHereAbout: 'The project lives right in {{path}}',
  placeInside: 'A new folder inside',
  placeInsideAbout: 'Autopilot creates a folder in {{path}} and puts the project there',
  newFolderName: 'Folder name',
  newFolderCreate: 'Create and pick',
  initRepo: 'Make it a git repository',
  initRepoAbout:
    'Autopilot runs git init here with an empty first commit; your files stay uncommitted.',
  initCommit: 'chore: start of the project',
  steps: {
    folder: 'Folder',
    idea: 'Idea',
    repos: 'Repositories',
    video: 'Video',
    agent: 'Agent',
    prompts: 'Prompts',
  },
  project: 'Project',
  pickRoot: 'Project root folder',
  title: 'New project',
  subtitle: 'Folder, idea, repositories with checks, models and prompts',
  stepsLabel: 'Steps',
  where: 'Where the project lives',
  start: 'Where to start',
  pathLabel: 'Folder path',
  check: 'Check',
  choose: 'Choose a folder',
  unreadable: 'The folder cannot be read',
  missing: 'No such folder',
  hasLoop: 'The folder already has a configured loop',
  attach: 'Attach',
  noGit: 'No git repositories found',
  foundIn: 'Found in <path>{{path}}</path>',
  lib: 'library',
  app: 'application',
  checks: '{{count}} checks',
  create: 'Create the project',
  review: 'Look and adjust step by step',
  redo: 'Set up again',
  what: 'What we build',
  ideaHint: 'The idea and goals are the agent’s compass',
  reposTitle: 'Repositories and checks',
  reposHint: 'Checks are the main safety net',
  agent: 'Agent',
  agentHint: 'Which agent to choose',
  fallbacksHint: 'So the night is not wasted',
  models: 'Models',
  modelsHint: 'Profiles save the subscription',
  tags: 'Task tags',
  tagsHint: 'Tags fine tune tasks',
  prompts: 'Prompts',
  promptsAbout:
    'The template already describes the whole loop: backlog, checks, commits, planning. Add the rules of your project. Placeholders like {{repos}} and {{checks}} are filled in before every session.',
  almost: 'Almost done',
  taskPrompt: 'Task prompt',
  fixPrompt: 'Fix prompt',
  firstTasks: 'First tasks',
  backlog: 'Backlog',
  notCreated: 'The project was not created',
  back: 'Back',
  next: 'Next',
};
