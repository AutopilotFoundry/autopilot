// Отчёты: выжимка для пересказа моделью, ежедневная сводка и итог запуска
export const report = {
  period: 'Period: {{from}} — {{to}}\n{{content}}',
  iterations:
    'Iterations {{count}}: done {{committed}}, plan {{plan}}, rollbacks {{rolledBack}}, empty {{empty}}, interrupted {{interrupted}}',
  work: 'Agent work: {{minutes}} min, spent ${{cost}}',
  doneTasks: 'Tasks done:',
  commits: 'Commits by repository:',
  rollbacks: 'Rollbacks:',
  rollback: '#{{number}} {{task}} — {{reason}}',
  decisions: 'Agent decisions:\n{{text}}',
  blocked: 'Blocked tasks:\n{{text}}',
  next: 'Next: {{task}} (open tasks {{count}})',
  backlogEmpty: 'the backlog is empty',
  clipped: '\n…the digest is clipped',
  more: '- …and {{count}} more',
  prompt: `You write a morning digest for a developer about what an autonomous agent did in their project over a period.
Below is a digest of the loop journal. Do not use tools and do not invent anything beyond the digest.

Answer in English, briefly, in this form:
Summary: one or two sentences about the main thing.
Done: up to 6 points, group small commits into meaningful changes.
Problems: rollbacks and blocked tasks with the reason, if any.
For the human to check: what is worth looking at by hand (branches, agent decisions, risky changes).

Digest:
{{digest}}`,
  daily: {
    title: 'Autopilot · daily digest',
    line: '{{count}} iter.: done {{committed}}, rollbacks {{rolledBack}}, plan {{plan}}',
    lineCost:
      '{{count}} iter.: done {{committed}}, rollbacks {{rolledBack}}, plan {{plan}}, ${{cost}}',
    more: '…and {{count}} more',
    rollback: '✗ #{{number}} {{task}}: {{reason}}',
    next: 'Next: {{task}}',
  },
  run: {
    title: 'Run report',
    body: '{{count}} iter.: done {{committed}}, rollbacks {{rolledBack}}',
    bodyCost: '{{count}} iter.: done {{committed}}, rollbacks {{rolledBack}}, ${{cost}}',
  },
  memory: {
    rotated:
      'Loop memory: older entries of {{key}}.md moved to the archive, the file is ≈{{after}} tok. of ≈{{before}}',
    failed: 'Loop memory: {{key}}.md was not archived — {{error}}',
  },
  noReason: 'no reason recorded',
};
