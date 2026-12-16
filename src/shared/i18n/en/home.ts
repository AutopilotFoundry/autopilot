// Экран всех проектов и первый запуск
export const home = {
  title: 'All projects',
  running: '{{active}} of {{total}} running',
  noAgentTitle: 'No agent found',
  noAgent:
    'The loop runs an agent through its CLI: claude, codex or opencode. Install one of them or set the path in the <settings>settings</settings>.',
  loadFailed: 'Projects did not load',
  welcomeTitle: 'A loop that works while you are away',
  welcome:
    'The agent takes the first task from the backlog, does it in all project repositories, the loop checks the build and lint, commits or rolls back, and moves on to the next one. Here you see what it did and can step in.',
  newProject: 'New project',
  newProjectAbout: 'Choose a folder, describe the idea, set up repositories, checks and models.',
  import: 'Import an old loop',
  importAbout:
    'A folder with loop.bash: settings, prompts, backlog and iteration history move over as a copy.',
  onboarding: {
    agentFound: 'Agent found: {{version}}',
    installAgent: 'Install Claude Code, Codex or OpenCode',
    agentPaths: 'Agent paths',
    git: 'Git: {{version}}',
    installGit: 'Install git',
    projectReady: 'The first project is connected',
    addProject: 'Create a project or import an old loop',
    newProject: 'New project',
    allDone: 'Everything is ready: the agent, git and the first project are in place.',
    hide: 'Hide',
    title: 'Before the first run',
    about: 'Three steps, and the loop can work while you are away.',
    done: 'done',
    notDone: 'not done',
    next: 'Next: {{shortcut}} — the command palette, the “Report” tab — what the agent did while you were away.',
  },
  card: {
    none: 'no iterations yet',
    configBroken: 'configuration cannot be read',
    tasks_one: '{{count}} task in the backlog',
    tasks_other: '{{count}} tasks in the backlog',
  },
};
