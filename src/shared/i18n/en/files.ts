// Файлы цикла: промпты и память
export const files = {
  group: {
    prompts: 'Prompts',
    memory: 'Loop memory',
  },
  name: {
    prompt: 'Task prompt',
    fixPrompt: 'Fix prompt',
    decisions: 'decisions.md',
    analysis: 'analysis.md',
    failures: 'failures.md',
  },
  about: {
    prompt: 'Instructions for every session: how to take a task, check and commit',
    fixPrompt: 'A short session after a failed check; the error text is appended at the end',
    decisions: 'Decisions the agent made when things were unclear',
    analysis: 'Analyses of mechanics and reasons for new tasks',
    failures: 'Rollback reasons of the current run; moved to the log archive at start',
  },
  width: 'File list width',
  restore: 'Files',
  nav: 'Loop files',
  stat: {
    prompt: 'prompt',
    backlog: 'backlog',
    failures: 'rollbacks',
    decisions: 'decisions',
    analysis: 'analyses',
  },
  chars: '{{value}} characters',
  tokens: '≈{{value}} tok.',
  archive: 'Archive',
  open: 'open',
  archived:
    'Older entries are archived: {{before}} → {{after}} characters in the file. Archive — {{archive}}',
  heavy:
    'The agent reads the highlighted files almost every iteration: the shorter, the cheaper the session. The loop moves older entries of decisions and analyses to .autopilot/archive by the threshold from the project settings (“Loop memory”); the agent searches there.',
  discard: 'Discard',
  save: 'Save',
  placeholders: 'Placeholders:',
  filled: '— filled in before every session.',
  stale: 'The file changed on disk while you were editing it',
  staleAbout:
    'Most likely the agent did it. Saving will be rejected: discard the draft to see the fresh version.',
  saveFailed: 'Not saved',
  unreadable: 'The file cannot be read',
  note: 'Prompt edits take effect from the next session, no loop restart needed.',
};
