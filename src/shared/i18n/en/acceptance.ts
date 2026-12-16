// Промпты приёмки: требования продакт-менеджера, его планирование и решение по готовой задаче
export const acceptance = {
  humanReturn: 'The human returned the task from acceptance',
  blockReview: 'tech review returned the task {{count}} times, remarks remain: {{titles}}',
  blockPm: 'the product manager returned the task {{count}} times, missing: {{titles}}',
  blockSilence: 'the product manager gave no readable decision, rounds: {{count}}',
  originReview: 'Returned by acceptance tech review. ',
  originPm: 'Returned by the product manager. ',
  reviewFocus:
    'This is a tech review of task “{{title}}”: the ranges hold only its code, do not review other places.',
  reviewFocusRepeat:
    'A repeat round. Last time these were returned — check they are fixed:\n{{titles}}',
  notDescribed: '(not described)',
  fixFinding: 'Fix ({{severity}}): {{title}}',
  findingFiles: ' Files: {{files}}',
  spec: {
    existing: '\nSubtasks already in place:\n{{list}}\n',
    next: '\nNext backlog tasks (do not include them in this one):\n{{list}}\n',
    criteria:
      '\nThe human’s reference and acceptance criteria (more important than the rest):\n{{criteria}}\n',
    singleSession: ' or the task fits into one session',
    branch: `
7. kind and slug — the task branch: kind is the change kind by Conventional Commits ({{kinds}}), slug is 2–4
   English words joined by hyphens, the essence of the task (item-durability).`,
    branchJson: ',"kind":"feat","slug":"short-name"',
    body: `You are the product manager of project “{{project}}”. An autonomous agent is about to work on a backlog task; before the first
line of code you define what “done” means and split the task into subtasks. The agent does one subtask per
session, and when all are closed you accept the task by your own requirements. Ask no one.

Task:
{{task}}
{{existing}}{{next}}
Project idea:
{{idea}}

Goals and the quality bar:
{{goals}}
{{criteria}}
Done means all the applicable layers:
{{layers}}
Content by the human’s decision: {{content}}.

Repositories:
{{repos}}

How to work:
1. Recheck the goal. Find the section about the project direction and reference in the repositories’ CLAUDE.md or AGENTS.md, compare
   the idea and goals above with it. State why this task serves the project goal. If it does not serve the goal, contradicts it or is already
   done — reject it (decision "reject") and explain why.
2. Find out what already exists: search the code (grep) and earlier work with \`autopilot task search "words"\`. Requirements
   describe what is missing for done, not what is done.
3. Compare with the reference: the sources named by CLAUDE.md and the human’s criteria. Describe the mechanic as a whole, as in the
   reference: rules and numbers, states, interactions with other systems, edge cases, what the user sees and does.
   Do not invent what can be checked against sources. Search only in the paths they name:
   a search of the whole disk (find /, find ~) is forbidden.
4. requirements (5–25): each one is one observable behavior or property you will later check in the code or in the
   interface; without the way to implement it. Cover the applicable layers and content. Only what the task is not done without.
5. outOfScope — what is deliberately excluded, so the agent does not sprawl.
6. subtasks — subtasks that do not exist yet, in execution order: each is a finished change the agent
   commits in one session. Do not repeat existing ones. Empty — if the existing ones are enough{{single}}.{{branch}}

Do not edit code, do not commit: any edit will be rolled back. The only thing you write is the file {{path}} with JSON
of one of these kinds:
{"decision":"build","goal":"Why the task serves the project goal","requirements":["A verifiable requirement"],"outOfScope":["What is excluded"],"subtasks":[{"title":"Subtask","details":"What to do, where"}]{{branchJson}}}
{"decision":"reject","reason":"Why the task should not be done"}
`,
  },
  plan: {
    criteria:
      '\nThe human’s reference and criteria (more important than the rest):\n{{criteria}}\n',
    body: `You are the product manager of project “{{project}}”. There are no open tasks in the backlog, and new tasks in this project
come from you: the autonomous agent only does them. Decide what the project needs most next. Ask no one.

Project idea:
{{idea}}

Goals and the quality bar:
{{goals}}
{{criteria}}
Done for every task means all the applicable layers:
{{layers}}

Repositories:
{{repos}}

How to work:
1. Find the section about the project direction and reference in the repositories’ CLAUDE.md or AGENTS.md. Compare what already exists with it:
   the code (grep) and earlier work (\`autopilot task search "words"\`). Blocked tasks are there too: do not add them again without
   a new reason.
2. Read the agent’s ideas in {{analysisPath}}: it writes down what it noticed while working.
3. First — started and unfinished features (no interface, parts not wired together, no content), then new ones by the
   reference, by importance for the user.
4. Add up to {{maxTasks}} tasks with the autopilot task add command. Each one is a whole feature for the user, with a body:
   why it serves the project goal and what it includes. You will write requirements and subtasks separately, before work on the task.

Do not edit code or files, do not commit: any edit will be rolled back.
{{rules}}
`,
  },
  verdict: {
    requirements: `Requirements you approved before the work (check each one):
{{list}}{{outOfScope}}
Why the project needs the task: {{goal}}`,
    outOfScope: '\nExcluded: {{list}}',
    noRequirements:
      'No requirements were written before the work: done means the applicable layers below.',
    noRequirementsCriteria:
      'No requirements were written before the work: done means the applicable layers below and the human’s criteria.',
    repeat: `
This is a repeat submission. You checked the rest in the previous round and did not return it: do not recheck it. Check
only that what was returned is fixed, by the new commits in the digest, and that they have no obvious breakage:
{{list}}
`,
    reviewReturned: '\nThe tech reviewer returned the task:\n{{list}}\n',
    noCommits: '(no new commits)',
    findings: `
The tech reviewer used up the return rounds, but remarks remain. Decide on each: what matters for the user —
return in missing, accept the rest as is and mention it in checked:
{{list}}
`,
    doneAfterReturn: 'Subtasks done after the return',
    doneAll: 'Subtasks done',
    noNotes: '(no notes)',
    digestRepeat: 'after your previous decision',
    digestTask: 'of the task',
    bases: '\nAll the task code — `git diff <base>..HEAD`, bases: {{bases}}.\n',
    noAspects: '- (not set)',
    defaultGoals: 'production grade',
    criteria:
      '\nThe human’s reference and acceptance criteria (more important than the rest):\n{{criteria}}\n',
    techDone:
      'The reviewer has already checked the code technically: do not repeat the review, look at what the task does for the user.',
    techNone:
      'There is no separate tech review: note obvious logic and reliability defects along the way, but the main thing is what the task does for the user.',
    whereReturned: 'returned item',
    whereRequirement: 'requirement',
    whereLayer: 'applicable layer',
    requirementNumber: ', with the requirement number in the title',
    body: `You are the product manager of project “{{project}}”. The autonomous agent closed all subtasks of a backlog task.
You decide: is it ready for the user, not just written. Ask no one.

Task: {{task}}

{{requirements}}

{{doneTitle}} with the agent’s notes:
{{done}}

Repositories:
{{repos}}

Code digest {{digestScope}} (commits and changed files, +added −removed lines):
{{digest}}
{{bases}}
Layers of “done”:
{{layers}}

Quality aspects, give a judgment on each applicable one:
{{aspects}}

Content by the human’s decision: {{content}}. Do not demand more than that, do not accept less.

The project quality bar:
{{goals}}
{{criteria}}{{repeated}}{{findings}}
How to accept:
1. {{techStep}}
2. Start with the digest and notes: use them to find where each {{where}} is done.
   Open only those places in pieces (\`git diff <from>..HEAD -- <file>\`, grep, sed -n), do not explore the project and do not
   read files in full. The digest is a map, not proof: confirm every requirement with code, not with a commit
   title or a note. If the digest does not point to the place — search the diff with grep before deciding. Also look through changed files that
   relate to no requirement: neighbors get broken there. Make sure the layers are wired — data reaches the interface, interface actions reach
   the logic, there are no stubs or “not yet”.
3. {{liveStep}}
4. {{scopeStep}}
5. {{strictnessStep}} Do not demand what is not in the requirements, layers and criteria; do not nitpick
   style. Each missing item is a concrete finished change for one agent session{{requirementNumber}}.

Do not edit code, do not commit: any edit will be rolled back. The only thing you write is the file {{path}} with JSON:
{"accepted":false,"checked":"what and how you checked: requirements, layers, aspects","missing":[{"title":"What is missing, briefly","details":"Where and what to do, files"}]}
accepted: true — only if the task is ready as a whole; then missing is empty.
`,
  },
  live: {
    requiredBrowser:
      'Check the task live in the browser (Claude in Chrome): start the app, go through the main scenario, empty and error states. This is mandatory: if the browser or the app did not start, do not accept — return a subtask “Check live: …” with the reason in missing.',
    requiredNoBrowser:
      'The human requires a live check, and the session has no browser: start the app with commands and check the scenario the way the user will see it. If you could not check live — do not accept, return a subtask “Check live: …” with the reason in missing.',
    browser:
      'Click through the task in the browser (Claude in Chrome) if it has an interface: the main scenario, empty and error states. If the browser is unavailable, check by code and write that in checked.',
    code: 'Check by code, do not start the app: windows, buttons, states and how they connect to data.',
  },
  scope: {
    flow: 'Check the feature as a whole, the way the user will see it: the whole scenario from entry to result, together with the parts that existed before the task. Return what is broken or unfinished in this scenario, even if the task did not touch it.',
    task: 'Check only what was done in the task: its requirements and its code. Do not judge what existed before the task and did not change in it.',
  },
  strictness: {
    blocking:
      'Return only what blocks: what makes the feature unusable, a broken requirement, a breakage. Mention small flaws in checked and accept.',
    complete: 'Return everything missing by the requirements, layers and aspects.',
  },
  digest: {
    more: '\n  … and {{count}} more: check them too, the full list — `{{command}}`',
    body: `{{repo}} (from {{from}}):
Commits:
{{commits}}{{moreCommits}}
Files:
{{files}}{{moreFiles}}`,
  },
};
