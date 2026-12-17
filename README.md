<p align="center">
  <img src="resources/brand/autopilot-icon.svg" width="128" height="128" alt="Autopilot">
</p>

<h1 align="center">Autopilot</h1>

<p align="center">
  <b>Autonomous coding agents that work through your backlog overnight.</b><br>
  Claude Code, Codex, OpenCode or any CLI. In parallel, with every change tested and safely merged.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download</b></a> &nbsp;·&nbsp; macOS · Windows · Linux &nbsp;·&nbsp; <b>English</b> · <a href="README.ru.md">Русский</a>
</p>

---

Autopilot runs an agent in a loop over your repositories. Each iteration takes one task from the backlog, implements it, runs your checks and either keeps the result as clean commits or rolls it back without a trace. When the backlog runs dry, the agent plans the next tasks from your project's idea and goals.

You come back to a history of small, checked commits, a report of what happened, and a loop you can steer at any moment from the app, the terminal or Telegram.

<p align="center">
  <img src="docs/screenshots/en/progress.png" alt="Progress: iterations with slots, task order and subtasks, cost of every session">
</p>

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/en/task.png" alt="A task with requirements, subtasks and its order"></td>
    <td width="33%"><img src="docs/screenshots/en/chat.png" alt="Discussion: the agent proposes task edits, you apply them with a button"></td>
    <td width="33%"><img src="docs/screenshots/en/parallel.png" alt="Parallel work settings"></td>
  </tr>
  <tr>
    <td align="center">Tasks with requirements and order</td>
    <td align="center">Plan the backlog in a conversation</td>
    <td align="center">Several agents at once</td>
  </tr>
</table>

## How an iteration works

```mermaid
flowchart LR
    A[Backlog task] --> B[Agent session]
    B --> C{Checks}
    C -- green --> D[Commits stay]
    C -- red --> E[Short fix sessions]
    E --> C
    E -- still red --> F[Rollback]
    F --> G[Reason saved to failures.md]
```

1. The first open task goes to the agent together with the project prompt.
2. The agent changes every repository it needs and commits by your rules (Conventional Commits by default).
3. Checks run in each repository with new commits, libraries first.
4. A red check gets a few short fix sessions.
5. The iteration is accepted, or rolled back: commits go to a `…-failed-N` branch, uncommitted changes go to `git stash`, and the reason lands in `failures.md` so the next attempts learn from it.

A task that keeps failing is blocked and the loop moves on. With several slots, each agent runs this cycle in its own copy of the repositories, and finished branches merge one at a time through a queue that rebases, re-checks and only then moves the run branch forward.

## Highlights

- **Works while you sleep.** When an agent hits its subscription limit, the next one in the queue takes over; the loop waits only when everyone is out.
- **Several agents at once.** Up to six agents work in parallel, each in its own git worktree. Finished branches merge one at a time through a safe queue.
- **Every change checked.** Your own checks after each task, short fix sessions when they fail, and a rollback that keeps the work in a branch and a stash: nothing is lost.
- **Features, not tickets.** A product manager agent writes requirements and accepts a feature only when it works end to end; an independent reviewer from another provider checks the code.
- **You stay in control.** Check the tasks that matter before they count as done, correct the agent mid session, plan the backlog in a conversation, order tasks one after another.
- **From anywhere, within budget.** Spending limits, a schedule and alerts; a Telegram bot and a CLI do everything the window does.

## Quick start

1. Install an agent CLI and sign in, for example [Claude Code](https://docs.anthropic.com/en/docs/claude-code), Codex or OpenCode.
2. Download Autopilot for your system from [Releases](../../releases). A new version installs over the old one and keeps your projects.
3. Create a project: pick the folder, then either let **Set up with AI** fill in the idea, goals, checks and first tasks, or go through the wizard step by step.
4. Press **Run the loop**.

Project files live in `<project>/.autopilot/` and are hidden from git automatically.

## Features

<details>
<summary><b>Agents</b></summary>

- Claude Code, Codex, OpenCode or your own CLI with `{model}`, `{effort}` and `{cwd}` placeholders. Custom CLIs are kept in a library in the app settings and picked per project.
- A fallback queue replaces the main agent while it is rate limited. Limits are detected from agent events (`rate_limit_event` for Claude), from Claude and Codex error texts, and from your CLI's pattern and exit codes. The reset time is read from the message.
- Model profiles per kind of work (task, simple, hard, planning, fix, report) and task tags such as `[ui]` or `[hard]` that switch the profile, the model of a single agent, the browser or MCP servers.
- Project subagents (review, search and your own) with a model per queue agent: Claude Code gets them natively, other agents get them as roles in the prompt.
- Attachments: images and files for notes, corrections and backlog tasks, added with a button, pasted or dropped.
- **Finish to the end** mode: the agent completes a feature in every layer (logic, wiring, interface, content, verification). An independent acceptance step checks it against layers, quality aspects and your reference, and returns what is missing as subtasks.
- **Project discussion**: talk to an agent about the backlog, plans and settings, even while the loop runs. It only reads; its proposals (new tasks, edits and order of existing ones, settings) apply with a button.
- **AI suggestions** for the idea, goals and review rules, and a quick setup of a new project from a couple of sentences: pick a work style and budget, the agent fills in checks, slot environment, rules and first tasks.

</details>

<details>
<summary><b>Quality gates</b></summary>

- `command`: the command must succeed.
- `ratchet`: the number of problems may not grow, and the baseline drops along with it.
- `progressive`: while the full check is red, only changed files are checked.
- Banned commands: a matching call is cut off and the agent gets an explanation.
- Backlog review: a cheap model checks new tasks against the project focus and your rules.
- Code review every N iterations or on demand (`autopilot review [--project]`, `/review` in Telegram). Reviewers queue like agents; findings above the threshold become `[review]` tasks at the top of the backlog. The reviewer never edits code.

</details>

<details>
<summary><b>Parallel work</b></summary>

Turn it on in **Settings → Parallel** by choosing 2 or more slots. With one slot nothing changes: the loop works in the project folders themselves.

- **Slots.** A slot is a standing worker with its own copy of all repositories (git worktree) in the app data, with the same layout, so sibling repositories still find each other. It takes the next ready task, switches its copy to the fresh run branch and carries the task to the end. Then it takes the next task in the same copy: nothing is cloned again.
- **Fast copies.** Folders like `node_modules` are cloned from the project (copy on write on macOS and Linux) instead of installed again; a setup command can build what is missing.
- **Merge queue.** Branches merge one at a time into the loop's run branch, never into `main` by themselves: rebase, run the checks again on the result, then move the branch forward without merge commits. All repositories move together or none does. A clean merge needs no agent and no tokens.
- **Conflicts and red checks.** A short agent session resolves a conflict or fixes a check that broke after the rebase. If it fails, the branch stays untouched and you decide: retry or remove it.
- **The live app, one slot at a time.** Sessions that open the browser wait for each other, because the app usually shares a database and ports; the other slots keep coding and take tasks that need no browser first. Slots can also get their own ports.
- **Tasks that run alone.** Tasks tagged `[solo]`, `[db]` or `[migration]` (configurable) never run next to others.
- **Visible.** Slot cards and the merge queue in Progress, and every iteration shows its slot, tags and the tasks it ran after.

</details>

<details>
<summary><b>Time and money</b></summary>

- Run limits by iterations and by cost, and a cap for a single session.
- On a subscription limit the loop waits for the reset or ends the run, your choice.
- A work window by hours and weekdays, pause on battery, no system sleep while running.
- Alerts for unusually expensive, slow or silent iterations.

</details>

<details>
<summary><b>Observability</b></summary>

- Live iteration view: the current tool, the journal, the duration.
- Iteration history with commits and a diff of every change, paged, with search and filters.
- Reports for a run, a day or a week, with an optional model summary that costs cents.
- Analytics of spending and outcomes over time.
- Branches to review after a run, optionally pushed to origin.
- System notifications, a tray icon and a mini window.

</details>

<details>
<summary><b>Projects and guardrails</b></summary>

- Several repositories per project: applications and libraries, with a rebuild after a rollback.
- The idea, goals and project docs go into the prompt; the task and fix prompts are editable.
- Every N tasks a separate iteration checks the project documentation (CLAUDE.md, AGENTS.md, README, docs/) against the code.
- Push and merge are off for agents by default: such commands are cut off for any agent.
- Forbidden files: paths agents must not change or even read. Any edit is undone after the session.
- Loop memory: older entries of `decisions.md` and `analysis.md` move to an archive the agent can search.

</details>

<details>
<summary><b>Telegram</b></summary>

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and paste the token in **Settings → Telegram**.
2. Press **Connect chat**, then **Start** in the bot. Commands are accepted only from the connected chat.
3. Choose the events: every iteration or rollbacks only, stops with a run report, subscription limits.

The bot keeps one live panel: a project card to run, stop or skip, the backlog, the journal and reports. Send any text, photo or file and the bot asks whether to steer the agent now, keep it as a note, or add it as a task.

Commands: `/status`, `/backlog`, `/task`, `/run`, `/stop`, `/skip`, `/plan`, `/note`, `/steer`, `/log`, `/report`, `/notify`, `/help`.

</details>

<details>
<summary><b>CLI</b></summary>

While the app is running:

```bash
autopilot status [project]
autopilot start <project> [--dirty]
autopilot stop <project> [--now|--revert]
autopilot plan <project>
autopilot review <project> [--project]
autopilot note <project> <text> [--always|--plan]
autopilot steer <project> <text> [--slot=N]
autopilot merges <project>
autopilot merge <project> <N> [--retry|--drop]
autopilot log <project> [N]
```

A project is its name or folder path. `autopilot help` lists everything.

</details>

## Languages

The interface, notifications, the Telegram bot, the CLI and the prompts for agents are available in English and Russian. Choose the language in **Settings → Language**; by default Autopilot follows the system language and falls back to English.

## Contributing

Autopilot is open source. Missing a feature or found a bug? Fork the repository and open a pull request — every one gets reviewed. See [CONTRIBUTING.md](CONTRIBUTING.md); ideas and bugs go to [issues](../../issues).

## License

[Functional Source License 1.1](LICENSE.md) (FSL-1.1-ALv2). Use, modify and share Autopilot freely — for yourself, your team and your company; the one thing you cannot do is offer it as a competing product or service. Every release becomes [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) two years after it is published.

## Development

```bash
npm install
npm run rebuild:native
npm run dev
```

`npm run typecheck`, `npm run lint` and `npm run build` must pass. `npm run dist` builds an installer for the current system, `npm run icons` renders the icons from `resources/brand`.

Translations live in `src/shared/i18n`: English is the source, every other language is type checked against it, so a missing key fails the build.
