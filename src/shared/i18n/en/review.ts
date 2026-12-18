// Промпты ревью: независимый ревьюер кода и проверка новых задач бэклога
export const review = {
  humanReturn: 'The human returned the task from review',
  severity: { critical: 'critical', major: 'major', minor: 'minor' },
  whole:
    '### {{name}} ({{dir}}) — the whole repository\nStudy the architecture, key modules and the riskiest places (data, security, concurrency, boundaries between repositories).',
  empty: '### {{name}} ({{dir}}) — no new commits {{base}}, skip',
  range:
    '### {{name}} ({{dir}}) — {{count}} new commits {{base}}{{truncated}}\n{{list}}\nCombined diff: `git diff {{from}}..HEAD`.',
  truncated: ' (the last {{max}} are shown; the whole range — `git log {{from}}..HEAD`)',
  defaultGoals: 'production grade: correctness, security, no hacks',
  rules: '\nThe human’s review rules:\n{{rules}}\n',
  body: `You are an independent code reviewer of project “{{project}}”. The code was written by an autonomous agent without human supervision;
your task is not to let bad work into the project. Ask no one.

What to review:
{{sections}}
{{focus}}
The project quality bar:
{{goals}}

How to review:
1. Look at the changes (\`git diff --stat\`, then the diff by files in pieces) and the surrounding code to understand the context.
   Read CLAUDE.md or AGENTS.md of the affected repositories: the project conventions are a criterion too.
2. Look for real defects: logic errors and edge cases, races, data loss, security holes, broken contracts
   between repositories, hacks and stubs, suppressed errors, violations of architecture and conventions, unfinished tasks
   passed off as done. Do not write about style or taste.
3. Verify every finding against the code: only what is confirmed goes into the report, with files and lines.
   critical — breaks the app, data or security; major — a defect or a clear violation of the bar; minor — a small improvement.
{{rules}}
Do not edit code, do not commit, do not change the backlog or loop files: any edit will be rolled back. The only thing you write is
the file {{path}} with JSON of this form (an empty list if there are no remarks):
{"findings":[{"severity":"major","title":"Briefly, what is wrong and where","details":"Why it is a defect and how to fix it","files":["repo/path/file.ts:42"]}]}
`,
  itemTitle: 'Fixes: {{title}}',
  files: 'Files: {{files}}',
  fix: 'Fix ({{severity}}): {{title}}',
  base: {
    afterRound: 'since the previous tech review round',
    fromStart: 'since the task start',
    inTask: 'in this task',
    afterReview: 'since the previous review',
    fromFork: 'since the fork from {{branch}}',
    whole: 'the whole repository',
  },
  frames: {
    prompt: `You review frames of a short video before it is published. The frames are images at the paths below, in order.
Score the video from 0 to 10 by each criterion and overall:
{{criteria}}
{{script}}
Answer with one JSON block and nothing else:
\`\`\`json
{"score": 0-10, "issues": ["what is wrong and in which frame, so that it can be fixed"]}
\`\`\`
The bar is {{minScore}}: below it the video goes back for fixes, so name every issue that keeps it below.`,
    script: 'The episode script:\n{{script}}',
  },
  backlog: {
    focus: 'Project focus. Allowed task kinds:\n{{allowed}}\nBanned:\n{{banned}}',
    blocked:
      'Tasks the human has already rejected or postponed. A new task about the same thing — reject:\n{{blocked}}',
    rules: 'The human’s rules:\n{{rules}}',
    body: `You check new tasks an autonomous agent added to the project backlog. Reject a task only if it clearly
breaks a rule below; when in doubt — let it pass.

{{rules}}

New tasks:
{{list}}

Answer only with a JSON array without explanations, one element per task: [{"n": number, "ok": true|false, "reason": "the reason for rejection in English, briefly"}]`,
    fallbackReason: 'breaks the review rules',
  },
};
