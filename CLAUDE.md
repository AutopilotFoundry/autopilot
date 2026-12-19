# CLAUDE.md

Autopilot is a desktop app (Electron; macOS, Windows, Linux) for an autonomous development loop driven by any CLI
agent: Claude Code, Codex or a custom command. The console sets up projects, keeps their prompts and backlog, runs the
loop "task from the backlog → agent session → repository checks → fixes → commit or rollback" and shows its progress.
The name says it: the loop flies the project on its own while the human is away.

## Commands

```bash
npm run dev            # electron-vite dev: window with hot reload of the interface
npm run build          # build main, preload and renderer into out/
npm start              # run the build (electron-vite preview)
npm run typecheck      # tsc over tsconfig.node.json and tsconfig.web.json
npm run lint           # eslint src --max-warnings 0
npm run format         # prettier --write . (style from @saintleroyalle/core)
npm run rebuild:native # rebuild better-sqlite3 for Electron (after an Electron version change)
npm run dist:mac       # dmg and zip (arm64, x64); dist:win — NSIS (x64, arm64); dist:linux — AppImage and deb
npm run icons          # render icons from resources/brand/*.svg (macOS only: qlmanage, sips)
bin/autopilot.mjs      # CLI: list, status, start, stop [--now|--revert], note [--always|--plan], steer, plan, log, call
```

Done means `npm run typecheck` and `npm run lint` are clean and `npm run build` passes. There are no tests.
The prettier, eslint, commitlint, lint-staged and base tsconfig configs come from `@saintleroyalle/core`, with project
rules on top (strict, react-hooks, no casts). husky: lint-staged before a commit (prettier and eslint over changed
files), commitlint checks the commit message.
Window snapshots for layout checks: `AUTOPILOT_CAPTURE="file.png#/route[#WxH][#light];…" npx electron-vite preview --skipBuild`.
Each system is built on its own machine (native SQLite module): `.github/workflows/release.yml` builds all three on a
`v*` tag. Icons come from `resources/brand`; the rendered result is committed.

## Main process structure

Modules follow DDD layers without a DI framework: dependencies are wired explicitly, no container.

- `src/main/modules/<module>` — `domain` (entities and policies without I/O), `application` (use case services and
  ports — interfaces for what a service needs from outside), `infrastructure` (ORM entity → mapper → repository,
  files, CLI). A module is assembled by `create<Module>Module(deps)` in `<module>.module.ts`; only what its `index.ts`
  exports is visible outside, and other modules import from `modules/<module>`, never from deep paths.
  - `project` — the project and its `config.json`, the `.autopilot` files, folder parsing, `ProjectService`.
  - `iteration` — an iteration and its history.
  - `backlog` — the backlog in the database: tasks (`backlog_items`: a feature with product manager requirements and
    acceptance progress) and subtasks (`backlog_subtasks`, one per iteration). Done and blocked items stay as searchable
    history. `created_by`/`finished_by` — the agent iteration: rolling it back undoes what the agent did to the backlog,
    human edits stay. Markdown only at the edges (wizard, discussion, "Paste as a list", migration):
    `BacklogMarkdownPolicy`. Files of earlier versions (backlog.md, done.md, blocked.md) move into the database in one
    transaction at start and on connect, and stay next to it with the `.imported` suffix (`BacklogFilesMigration`).
  - `loop` — the loop. Agents are adapters in `infrastructure/agents` (claude, codex, custom) behind
    `AgentRegistryPort`; each writes the session log in a shared event format (`agent-log.ts`). The prompt goes to stdin.
    `ReviewService` — iteration review the loop does not wait for: a mark, `git revert` when the loop is stopped, or a
    task for the agent at the top of the backlog. The fallback agent queue (`agent.fallbacks`, each with its own models
    per profile) replaces the agent on a limit (`AgentSessionService`); `loop.limitReturn` decides whether to try to go
    back to it. Task tags change the profile of the whole queue and, selectively, the model of a single agent
    (`sessionModel`). Claude gets project subagents (`config.subagents`) via `--agents`; agents without their own
    subagents get them as roles in the prompt. Custom CLIs can be added as a library in the app settings
    (`customAgents`); an agent missing on the machine is not picked for the queue, and a run checks the whole queue.
    The loop itself: `LoopSupervisor` (engines per project, crash recovery), `LoopEngine` (a run: branch, limits,
    journal), `IterationRunner` (session → checks → fixes → outcome), `AgentSessionService` (subscription limit,
    protection of loop files), `VerificationService`, `RollbackService`, policies in `domain/polices`.
  - `report` — report, analytics and memory hygiene. `ReportService` — a report for a period: a summary of iterations
    and of what was appended to the loop memory files (no model), a retelling by the cheap "Report" profile on a button
    press — the model sees only the digest, the answer is cached by its content. An iteration records the sizes of the
    memory files at start (`file_marks`); they locate what was appended in a period. `InsightsService` — analytics
    (`AnalyticsBuilder`, computed in memory), prompt and file sizes in tokens, compaction of decisions/analysis by a
    cheap model with a copy in logs. `DigestService` — the daily digest; delivery (Telegram, webhook) in
    `platform/notify`, the schedule in `presentation/desktop/digest-scheduler.ts`.
  - `settings` — app settings.
  - `chat` — discussing the project with an agent (the "Discussion" tab). `ChatService` runs turn by turn in a
    read-only session (`readOnly`: Claude without Edit/Write, Codex in a read-only sandbox) through the agent queue with
    the "Planning" profile model; Claude continues the session (`--resume`), others get the history. The project state
    for each turn — `ChatPromptPolicy`. The agent sends changes as `autopilot-backlog`, `autopilot-config` and
    `autopilot-note` blocks (`ChatProposalPolicy`); the human applies them with a button, the backlog with a file
    version check. The conversation is `.autopilot/chat.json`, earlier ones `.autopilot/chat-archive`.
    `AssistService` — AI hints in forms (`assist.field`: idea, goals, rules) and quick setup of a new project
    (`assist.setup`, answer per `assistSetupSchema`: repos, slot environment, rules, protected paths, first tasks). The
    human picks the work style (`shared/work-style.ts`, sets workflow) and the spending mode (presets) before it runs,
    and the agent and model in a confirmation dialog. Both
    and the discussion go through `ReadOnlyAgent`. The wizard draft works without writing the project to the database.
  - `media` — the video pipeline's generated assets (`media_assets`): the agent calls `autopilot media generate`
    with the session task token; `MediaService` takes the provider and model from `config.content.generators`, the
    key from app secrets (`app.setSecret`, `secret:provider:<name>`), checks the budget (`MediaCostPolicy`, prices
    from generator params) and writes the file into the session folder. Adapters: fal, OpenAI, ElevenLabs.
  - `publish` — publications (`publications`): `autopilot media release` creates drafts per series channel; a draft
    waits for `.autopilot/releases/<episode>.mp4`, then for approval (`publish.mode` approve) or goes to the channel
    schedule; `PublishService` ticks every minute, uploads (YouTube, TikTok, Instagram, marked as AI where
    possible) and refreshes stats, whose summary goes into the `{{content}}` prompt variable.
- `src/main/platform` — mechanics without rules: processes (a process group on macOS and Linux, `taskkill /T` on
  Windows; the shell is the login shell or cmd.exe), git, the database (TypeORM, better-sqlite3, migrations in
  `platform/database/migrations`), notifications and sleep blocking, atomic writes.
- `src/main/shared` — the core: `DomainError`, `Clock`, `EventBus`.
- `src/main/presentation` — IPC (`ApiRouter` validates every input with zod, `ProjectSummaryQuery` builds the summary
  for the window from three modules), the CLI socket, the window, the tray, the Telegram bot (`presentation/telegram`):
  one live panel, the project card, backlog, notes, steering with rollback, photos and files; decisive actions are
  confirmed.
- `src/main/app.ts` — the composition root; `src/main/index.ts` — the Electron lifecycle.
- `src/preload` — the `window.loop` bridge: `invoke(channel, input)` and `subscribe(event)`, nothing else.
- `src/renderer` — React 18, TanStack Query (the cache is updated by events in `lib/events.ts`, no polling) and Router
  (hash history), Tailwind 4, Radix Dialog, CodeMirror 6.

## Data and resilience

- SQLite in userData (`autopilot.db`): projects, iterations, the journal of running runs (`loop_runs`), settings. The
  schema changes only through TypeORM migrations; columns have explicit types (esbuild does not emit decorator
  metadata), names are snake_case.
- Everything about a project except the backlog (it is in the database) lives in its `.autopilot/` folder:
  `config.json`, prompts, decisions/analysis/failures, `logs/loop.jsonl`, `logs/iteration-NNN[-fixK].jsonl`,
  `attachments/` — the human's images and files for notes, steering and tasks (linked in task text as
  `![name](.autopilot/attachments/…)`). The folder is hidden from git via `.git/info/exclude`.
- Iteration history in the window is paginated (`iterations.page`, `components/pagination.tsx`): the database does the
  outcome filter, search and counting. Lists without pages render in chunks (`components/infinite-list.tsx`); panel
  borders drag and collapse (`components/resizable.tsx`). The loop journal is the project's bottom panel
  (`components/journal-dock.tsx`, ⌘J).
- Config and prompts are reread before every iteration. Only the human changes them: the session rolls back an agent
  edit (`ProtectedFilesSnapshot`) and accepts an edit made through the app. `notes.json` — the queue of human notes —
  is protected the same way: `next` is consumed by the next iteration, `plan` by a planning session, `always` lasts
  until cancelled; an iteration interrupted by the human returns the consumed ones.
- Steering (`loop.steer`): the agent session is cut (`RunContext.steer`) and continues with the note — for Claude in
  the same session (`--resume`, id from the init event), for others anew with the note at the end of the prompt. The
  `revert` mode first rolls back the iteration's changes (commits to the `-failed-N-steer-K` branch, the rest to the
  stash). A command matching `loop.bannedCommands` is cut the same way (`CommandBanPolicy`).
- Backlog review (`loop.backlogReview`, off by default): after an iteration with new tasks, the "Report" profile model
  checks them against the focus, recently blocked tasks and the human's rules (`BacklogReviewPolicy`); rejected ones
  are blocked with a reason or kept with a warning. A failed check leaves the tasks alone.
- Long iteration (`loop.durationAlertFactor`): N times longer than the median of recent ones (at least 10 min) — a
  journal entry and a notification (`DurationAnomalyPolicy`); the session is not cut.
- `LoopStatus.activeTool` — the last started and unfinished tool call: the header gauge shows it and its time.
- `config.focus` — the kinds of tasks the agent creates on its own (new, improvement, reliability, performance); when
  not all are on, the prompt gets a prohibiting addendum (`focusAddendum`).
- Agent session: after the result (`result` for Claude, end of turn for Codex), a process that does not exit within
  60 s is killed (`cli-session.ts`); no events for longer than `loop.silenceAlertMin` — a journal entry and a
  notification, the session is not cut.
- The `revert` stop cuts the iteration through interruption (rollback to the -failed-N branch and the stash) and keeps
  the loop from continuing.
- App crash: at start, agent processes of cut iterations are killed (the pid is checked by command), the iterations
  get the "interrupted" outcome, and runs from `loop_runs` continue in their branches.
- Writes of loop files and config are atomic (temporary file and rename).
- Protected paths (`config.protectedPaths`, empty by default): `ProtectedPathsGuard` snapshots the repositories before
  the session (HEAD, `git stash create`, contents of untracked protected files) and afterwards restores what was
  touched, a committed change as a separate commit. Claude gets the same paths in `--disallowedTools`, all agents a
  prompt section.
- Push and merge by the agent (`loop.agentPush`, `loop.agentMerge`, off by default): `GitGuardPolicy` provides the
  patterns `AgentSessionService` uses to cut the command for any agent, and `Bash(git push:*)` rules for Claude.
  The loop itself pushes the branch after a run (`loop.pushBranch`).
- Loop memory (`config.memory.compactTokens`, 12 000 by default, 0 — off): `MemoryCompactor` (report module) after a
  finished iteration moves the oldest entries of overgrown decisions/analysis to `.autopilot/archive`
  (`InsightsService.rotate`, `MemoryRotationPolicy`), no model involved. Archive plus file is an unchanged history, so
  the report marks (`file_marks`) are counted over it. The agent gets `memoryArchiveAddendum`: search the archive.
- Subscription limit (`LimitPolicy`): first the agent event (`rate_limit_event` for Claude), then the session error
  texts (error result, error, stderr, lines outside the stream; not the whole output), for a custom CLI
  `limitPattern` and `limitExitCodes`. The reset time is parsed from the text and the wait lasts until it. A session
  that fails within seconds without actions means "agent unavailable". Agent limits are stored by `agentKey`, not by
  queue position.
- Independent review (`config.review`): `CodeReviewService` — a `review` iteration every N iterations with commits,
  on a button or as a one-off run (`loop.reviewOnce`, scope `new` or `project`; in a running loop — before the next
  iteration). What: `new` — per repository, the commits after the previous review mark
  (`.autopilot/review-marks.json`); the first review starts from the fork off the main branch, on the main branch
  itself the whole repository; `project` — a full audit. Who: `reviewerQueue` — the first reviewer (auto — an agent of
  another provider) and the other queue agents in case of a limit, each with its own review model (`review.models`,
  otherwise the "Planning" profile). The reviewer writes JSON findings to logs, its edits are rolled back, findings at
  or above `minSeverity` become `[review]` tasks at the top of the backlog; the mark moves after a readable report. A
  review is not counted as a loop failure.
- Workflow (`config.workflow`): `delivery` iterative or complete — in the second, `workflowAddendum` requires finishing
  the feature in all `layers` with `content` (none, sample, full) and queuing unfinished parts as next tasks.
  `newTasks` (`taskAuthor` — accounting for whether there is a product manager): agent — the agent creates tasks
  itself; pm — on an empty backlog and on a button the product manager plans (`AcceptanceService.plan`, a plan
  iteration with its model, tasks with origin pm), the agent only splits its own; human — `LoopEngine` ends the run on
  an empty backlog.
  Work: the loop takes the first open task; a task without subtasks gets one — itself. An iteration does one subtask.
  The agent works with the backlog via the `autopilot task` command (show, done, split, block, add, list, search): the
  session gets a token (`AgentTaskGateway`, rights by role: work, plan, read) and a folder with a wrapper at the front
  of PATH (`installAgentCli`: the app executable in Node mode runs `bin/autopilot.mjs`), and the command goes to the
  app socket (`agent.task`). The prompt gets the task, requirements, subtask progress and a short command list
  (`AgentTaskViewPolicy`). A committed but unmarked subtask is closed by the loop.
  Acceptance (`workflow.acceptance`, only in complete; `acceptanceActive` — at least one of the two roles is on): the
  product manager (`acceptance.pm`: its own models in the reviewer queue, `maxReturns`, `scope` task or flow — only
  what was done or the whole scenario, `check` auto, code or live, `strictness`, `aspects`, `criteria`) writes
  requirements before the work in a `spec` iteration — checks the task against the project goal and the reference,
  splits it into subtasks or rejects it. When all subtasks are closed, `AcceptanceService` runs the tech review
  (`acceptance.techReview`) — the "Code review" reviewer looks only at the task's commits (bases are in the task row);
  in a repeat round, after the previous one (`scope` round) or everything again (`scope` task); threshold and rules —
  `techReviewSettings` on top of "Code review". It moves the regular review mark if it covered everything unreviewed.
  While the tech review finds something important, the product manager does not start. Then the product manager
  decides on the requirements in an `acceptance` iteration (browser per `check` and `browser.mode`). Returns are
  subtasks of the same task; the roles have their own counters: when the tech review runs out, the product manager
  decides on its remarks; when the product manager runs out or no roles remain, the task is blocked. Rules —
  `AcceptancePolicy`; the checkers' edits are rolled back, the backlog is read-only for them. [review] tasks (review
  findings as subtasks of one task) skip acceptance.
- Browser (`config.browser.mode`): tagged — by tags, always — tasks and fixes, never — nobody. A tool answer
  "extension is not connected" gives one warning and notification per run; `app.checkBrowser` checks the connection
  with a short haiku session with `--chrome`.
- Project settings are split into tabs; sections, tabs and search words live in
  `renderer/src/lib/settings-index.ts`, used by the screen's search field and the command palette. App settings
  sections are indexed there too (`appSettingsSections`).
- Documentation (`config.docs`: `scope` auto or listed, `files`, `optimize`, `everyIterations`, 10 by default): after
  N tasks with commits since the previous check — a separate `docs` iteration (`DocsUpkeepPolicy`, `docsUpkeepPrompt`
  with commits per repository); without edits it is "empty", but not a failure. Changing the agent adds its file
  (`withAgentDocs`).
- An iteration stores `work` — a snapshot of the task and subtask (with origin) at start: "Progress" shows the iteration
  kind, the task and its subtasks (`backlog.get`); the link opens the task in the backlog (`?item=`).

## Video projects

`config.kind`: `code` or `content`. A content project is a Remotion repository scaffolded at creation
(`ContentScaffold`), one composition per episode in `src/episodes/<slug>`; `config.content` holds the style, format,
series with characters, generators, quality criteria, publishing and budget, presets in `shared/content-style.ts`.
The loop is the same; the `video` check (`VideoCheckService`) renders the episodes changed by the iteration, checks
size and length with Remotion's ffprobe, takes frames one by one with its ffmpeg (no fps/select filters there) and
has the "Report" model score them (`FrameReviewPolicy`, images via `CompletionRequest.images`); a passing render is
copied to `.autopilot/releases`. Prompts — `prompts:contentPrompt`/`contentFixPrompt` with `{{content}}`
(`ContentBriefPolicy`, with `content.playbook` — the format recipe). Presets with a pipeline (`dialogue`: Nano
Banana edit keyframes, Kling 3 clips, ElevenLabs voices per character, sync lipsync, the template's data-driven
`src/formats/dialogue.tsx` composition from `episode.json`) fill generators, the recipe and a starter series. The window: the "Video" tab (`screens/video.tsx`), the "Video" settings tab, secrets in the
app settings.

## Parallel work and task order

- Task order (`backlog_items.after`, `TaskOrderPolicy`): a task is ready when every predecessor is done and its branch
  is not waiting to merge (`merge` pending or failed holds it); a deleted one does not hold, a blocked one does. The
  loop takes the first ready one (`BacklogService.ready`), the agent gets the predecessors' outcomes in the task
  (`AgentTaskViewPolicy.work`) and creates chains with the `after` field (id, exact title or `prev`). Cycles are
  forbidden (`setAfter`).
- The discussion sees open tasks with short numbers (`#a1b2c3d4`, `shortTaskId`, reference lookup — `findTaskByRef`)
  and edits existing tasks with an `autopilot-edit` block (fields, `after`, `solo`, position, deletion).
  `BacklogService.edit` validates the whole batch first (references, cycles after all edits), then writes. The `solo`
  tag (`SOLO_TAG`) — the task runs alone in parallel work, on top of the exclusive tags in settings.
- Planning edits existing tasks with `autopilot task edit` within `workflow.planEdits` (none, order — after/solo/position,
  all — also texts and tags; only the human deletes). `BacklogRepository.applyEdits` writes the batch in one transaction
  and, for an agent iteration, records the previous values in `backlog_edits`; the iteration's `revert` restores them.
- Human check (`workflow.humanCheck`: scope marked — the `check` tag, all — every task; wait dependents/loop).
  `AcceptanceService.complete` is the only place where the loop marks a task done: with a check, it gets
  `backlog_items.human_check = pending` (`HumanCheckPolicy`), holds the tasks "after" it (`TaskOrderPolicy`), and in loop
  mode all new work (`LoopEngine.waitForChecks`, phase `waiting-check`; `ParallelLoop` hands out no tasks).
  The decision — `LoopEngine.resolveCheck`: accept or return (the remark becomes a subtask, the task goes first,
  `returnItem`).
- An iteration stores a snapshot of the task (`IterationWork`: slot, tags, predecessors with their state) —
  `BacklogService.iterationWork`; "Progress" shows it as marks (`components/work-marks.tsx`).
- `config.parallel.slots > 1` — `ParallelLoop` (`loop/application/parallel`) instead of the loop in the repositories
  themselves. A slot is a copy of the repositories (`WorktreePool`, folder `worktrees/<project>/slot-N` in the app data,
  same layout) and a `SlotProject`: `repoDir`/`workDir` — the copy, `sourceDir` — the project folder,
  `env`/`ports`/`expand` — the slot's ports (`{port:name}` in check and setup commands). Folders in
  `parallel.copyDirs` (`node_modules` by default) are cloned into a new copy from the project folder
  (`platform/files/clone-dir.ts`: `cp -c` on macOS, reflink on Linux) before the setup command; relative links point to
  neighbours in the same copy. With `parallel.liveAlone`, browser sessions run one at a time (`LiveAppLock` in
  `run-context.ts`, held by `AgentSessionService.run`): the project app usually lives on a shared database and ports.
  While the browser is busy, `SlotSchedulingPolicy.pick` gives a free slot the first ready task without a browser
  (`AgentProfilePolicy.usesBrowser`). Slot task branches are pushed at the end of the run together with the run branch
  (`ParallelHost.recordTaskBranch`). A slot context is its own `RunContext` with a `SlotRun` (the stop is shared with
  the run); agent limits and iteration numbers are shared (`AgentLimits`, `IterationNumbers`). A slot carries a task to
  the end in its branch off the main one; review, docs check and planning take one slot at a time, and their commits
  become a done task in the queue (`BacklogService.addMerge`). Exclusive tags and `solo` — `SlotSchedulingPolicy`.
  Copies are removed with a button in settings and together with the project (`LoopActivity.removeWorktrees`).
  Slot environments (`parallel.start`/`stop`) are owned by one registry, `SlotEnvironments`: the loop starts an
  environment before the slot works and stops it at the end of the run, the human uses the button on the slot card
  (`loop.environments`, `loop.environmentAction`, the `environments` event), also without a run, on the copy as it is
  (`WorktreePool.attach`). An environment the human started outlives the run; the run's slot takes the ports of an
  environment already up. Removing copies and quitting the app stop all environments.
- Merge queue (`MergeQueue`) — tasks with `merge` pending/failed in the database (survives a stop and a crash); its
  progress is in the engine's memory. Its own `merge` copy: rebase onto the main branch, a conflict and a red check are
  sessions of a `merge` iteration, checks on the result, a manual gate (`parallel.merge`), fast-forward of the run
  branch in the project folder (`GitClient.fastForward`: `merge --ff-only` for the checked-out branch, otherwise
  `update-ref` with the old value) in all repositories or none. A failure — `merge: failed`, the branch is intact;
  "Remove" blocks the task. "Merge" with the loop stopped is a one-off run `once: 'merge'`. Window: `loop.merges`,
  `loop.mergeAction`, the `merges` event.

## Loop settings that save tokens

Automatic task blocking after N rollbacks in a row, a cap per session (`--max-budget-usd` for Claude), run limits,
the schedule and waiting for power, a warning about an expensive iteration (`CostAnomalyPolicy`), the report retelling
only on a button and cached by content.

## Settings

The project and app settings screens have two levels: "Basic" (work mode, project, agent, models, task tags,
subagents, limits and schedule, repositories) and "Advanced" (`?mode=advanced`: loop fine tuning, prompt variables
`config.variables`, agent environment, copying from another project). Mode presets — `components/settings-extras.tsx`.
A new config setting gets a default in the zod schema so that older config.json files still load.

## Autopilot traces

Project links live in `src/shared/brand.ts` (latest release, repository, issues, CONTRIBUTING); the window opens them
by name (`app.openLink`, `app.share`), never by address. `loop.trailer` (on by default): after an iteration is
accepted, the loop appends the `Shipped-With: Autopilot <…/releases/latest>` trailer to its commits
(`GitClient.addTrailer`: rebase --exec with amend, no hooks, no duplicates) before the iteration records the shas.
"Share" in the report (`components/share-dialog.tsx`, `lib/share-card.ts`): a 1200×630 canvas card in the chosen
language (copy, save via `app.saveImage`), post text with the link and X/LinkedIn/Telegram intents, and a shields.io
badge for the README; a report with three or more tasks offers sharing on its own (`offer.share`, dismissible
forever). The "Open source" section in the app settings invites forks and pull requests.

## Security

The window is sandboxed without Node; IPC is accepted only from the app page; navigation and permissions are denied;
Finder opens only folders of connected projects; the CLI socket is owner-only (0600 file, a named pipe on Windows);
the Telegram token is encrypted with `safeStorage` and never sent to the window.
Check commands come from the project config and run in the user's shell: this is a deliberate feature.

## Design

The "chart recorder" world: the iteration strip (`components/strip-chart.tsx`) is the main element. One state
vocabulary for the whole app (`lib/vocabulary.ts`): done, plan, empty, rollback, interrupted, running — each with a
mark shape and a color. Color tokens live in `styles.css` for the light and dark themes; new colors go there, not into
components. Design context for the impeccable tool: `PRODUCT.md` and `.impeccable/`, kept locally by the author and
ignored by git.

## Languages

- Dictionaries — `src/shared/i18n/{en,ru}/<namespace>.ts` (i18next). English is the source, Russian is declared
  `satisfies Translation<typeof en>`: a missing or extra key is a tsc error. Keys are called with the namespace
  (`t('errors:chatEmpty')`); types check them as well as template keys like ``t(`loop:phase.${phase}`)``.
  Plural forms use the `_one`/`_other` suffixes (Russian adds `_few`/`_many`). A new namespace is registered in
  `resources.ts`.
- The instance — `shared/i18n/instance.ts`: the module is shared, but the main process and the window have their own
  instances. The main process sets the language from settings (`AppSettings.language`: system, en, ru; `locale` — the
  resolved one) and sends the `locale` event on change; the window gets the language at open as a process argument
  (`LOCALE_ARGUMENT`) and on the event rebuilds the tree (`LocaleRoot`) and refetches queries. The menu, tray and
  Telegram commands are rebuilt there too.
- Main process texts (`DomainError` errors, the loop journal, notifications, Telegram, agent prompts) are composed in
  the language at the moment of writing: old journal lines and iteration outcomes keep their language.
- Defaults with text (finishing layers, acceptance aspects, commit rules, prompt templates, subagents) are functions,
  not constants: a project gets them in the language it is created in.
- zod schema messages are `v('…')` keys from `validation.ts`; `issueText`/`issueWithPath` give the text in the display
  language.
- Date and number formats go through `intlTag()`/`formatDate`, not `'ru-RU'`. The iteration number is `ui:number`
  (#7 / №7).
- The CLI (`bin/autopilot.mjs`) is outside the build, its dictionary is `bin/cli-texts.mjs`; it asks the app for the
  language (`app.settings`), agent sessions get it in `AUTOPILOT_LOCALE`, without the app — `LANG`.
- The README exists in English (`README.md`) and Russian (`README.ru.md`); edit them together.

## Rules

- Code comments are in Russian and describe current behaviour. Texts for the human and the agent go only through
  dictionary keys (see "Languages"), never as strings in code.
- Explicit code: access modifiers on class members, no `as` (except `as const`), `any`, `ts-ignore`, empty catch,
  side effects in `filter` or hidden mutation.
- Policies, mappers and services are classes. Rules and numbers live in policies and config, not in services.
- Queries go through TypeORM (find options, QueryBuilder); SQL expressions only where the ORM cannot, with a comment.
- A new main process call: a type in `ApiContract`, a handler with a schema in `ApiRouter`, a hook in `lib/queries.ts`.
- Autopilot does not start a project while the old `loop.bash` loop script is alive in its folder: two loops would get
  in each other's way.
