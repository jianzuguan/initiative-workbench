# Decisions

Non-obvious choices, newest last. Each entry: what, why, and what would make us revisit it.

## 2026-12-14: Hono over Fastify

Small, typed routing with no plugin system to learn; pairs with `ws` directly. Revisit if we need Fastify's schema-based serialization speed (we won't at one user).

## 2026-12-14: react-resizable-panels over dockview

The four panels are fixed; we don't need tabbed docking or floating windows. Persisting sizes is built in. Revisit if Zo wants to drag panels into tabs.

## 2026-12-14: Features and WorkItems added next to Groups

Zo asked for initiatives to break into parallel features with status (in progress, in review, PR ready) and multiple branches/stacked PRs per repo. Groups stay for free-form organization; features carry status and PR links. Worktrees stay independent: a WorkItem only references one.

## 2026-12-14: Store raw SDK messages in their own table

`RawEvent` (1 raw : 0..n normalized `Event`). Lets us re-run the normalizer after SDK upgrades or rule changes without losing data.

## 2026-12-14: Pass our own `sessionId` to the SDK

The engine session id is known before the process starts, so the DB row and UI exist immediately and a crash mid-start is recoverable. Pattern borrowed from AgentsInTheCloud (MIT).

## 2026-12-14: Long-lived streaming-input query per running session, closed when idle

Streaming input is required for `interrupt()` and `setPermissionMode()`. Idle sessions are closed and later `resume`d so many sessions don't hold many processes.

## 2026-12-14: Final answer = last top-level text block of a cleanly finished turn

Interrupted, errored or steered turns have no final card. Rule lives in one pure function (`render/turns.ts`).

## 2026-12-14: Biome for lint and format

One fast binary instead of ESLint + Prettier + plugins; keeps `pnpm verify` quick for agents.

## 2026-12-14: Fake engine adapter for tests

Everything above the adapter is tested with scripted events, so `pnpm verify` costs no tokens and runs in CI without credentials.

## 2026-12-14: Defaults taken for open questions

Pending Zo's answers: WSL2 systemd first; settings-respecting permission policy with no timeout; one refreshed review item per session; research results attach to the inbox item with a "send to parent" button. See docs/PLAN.md table.

## 2026-12-14: All app storage follows XDG

Zo's rule. Config in `~/.config/initiative-workbench`, data (DB, initiative folders, app-created worktrees) in `~/.local/share/initiative-workbench`, logs in `~/.local/state/initiative-workbench`, cache in `~/.cache/initiative-workbench`; env overrides honoured. Same layout on macOS (not `~/Library`) so one rule everywhere. Initiative working folders moved from `~/initiatives/<slug>` to the data dir.

## 2026-12-14: Documents live in `docs/`

Zo's rule. PLAN.md, DECISIONS.md and any future documents go in `docs/`; only README.md and CLAUDE.md stay at the root, because tools look for them there.

## 2026-12-14: Run TypeScript directly in Node (type stripping), no server build

Node 22.18+ strips types natively. The server and `shared` run from `.ts` source with `.ts` import extensions and `erasableSyntaxOnly`; only the UI has a build (Vite). Removes a build step, source maps and `dist/` resolution issues. Cost: no enums/parameter properties/namespaces. Revisit if a dependency needs emitted JS.

## 2026-12-14: Adapter interface lives in the server, as a per-session handle

From the fresh-context architecture review. `start(spec, onBatch)` returns an `EngineSession`; fork is `spec.resume.fork`. Shared keeps only the normalized events the UI renders, so raw engine messages never reach the wire.

## 2026-12-14: Only four tables in milestone 1

`sessions`, `events`, `raw_events` (and migrations). Initiatives, groups, features, inbox etc. are added by the milestone that uses them, each with its own migration.

## 2026-12-14: config.json instead of config.toml

Zod validates it and no TOML parser is needed. Lives in `~/.config/initiative-workbench/`. Secrets go in `~/.config/initiative-workbench/env` (read by the systemd unit), never in config.json.

## 2026-12-14: Panel layout saved in localStorage, not the database

react-resizable-panels' `useDefaultLayout`. Layout is per-browser anyway; the Tauri wrapper keeps its own storage.

## 2026-12-14: Stopping an idle process doesn't change session status

Found by the smoke test: server shutdown stopped every engine and marked finished sessions "stopped". Now only a mid-turn session becomes `stopped`.

## 2026-12-14: Smoke test uses playwright-core with system or downloaded Chromium

`CHROMIUM_PATH` for a local browser; CI installs Chromium via `playwright-core install`. No `@playwright/test` runner: the smoke test is one plain script so `pnpm verify` stays one command.

## 2026-12-14: CI checks out with plain git
The repository uses SHA-256 object IDs and `actions/checkout` fails to fetch them. The workflow runs `git init --object-format=sha256` + `git fetch` instead. Switch back to `actions/checkout` once it supports SHA-256 repos.

## 2026-12-14: "Design system" with an in-app catalogue instead of Storybook
Zo asked for one place for all reusable UI, tested and browsable. The folder is `packages/ui/src/design-system/` (the common name for tokens + components + usage docs); the browsable page is its **catalogue** at `/design-system.html`. A second Vite entry instead of Storybook: no extra dependency tree, same build and tokens as the app, works in Tauri later, and the smoke test checks it. Revisit (Storybook or Ladle) if we want per-component interaction tests or visual diffs.

## 2026-12-14: Tokens are a TypeScript object applied as CSS variables (superseded below by shadcn/ui)
`tokens.ts` is the single source; `applyTokens()` writes `--color-*`, `--space-*` etc. on `:root`. Component styles are CSS modules that use only these variables, and the catalogue renders the same object, so it can't drift.

## 2026-12-14: Design-system rules enforced by a script, not a lint plugin
`scripts/check-design-system.ts` (run by `pnpm lint`) rejects raw elements, `className`/`style`, hex colours and stylesheets in feature code. A unit test requires a catalogue entry for every exported component. Simple regexes; refine if they produce false positives.

## 2026-12-14: "Unsorted" is a bucket, not an initiative
Sessions created before milestone 3, or without a placement, have a null `initiative_id`. The migration creates no initiative; `GET /api/tree` returns them under `unsorted`, and their working directory stays `<data>/initiatives/unsorted`, so the slug `unsorted` is reserved. A real "Unsorted" row would need special cases for archiving, renaming and moving.

## 2026-12-14: Ordering is a dense 0..n-1 integer per sibling list
`organization/reorder.ts` moves an item to an index and renumbers its siblings, returning only the rows that changed. Simpler than fractional keys and fine at personal scale (tens of siblings). `POST /api/move` does the re-parent and renumber in one transaction.

## 2026-12-14: Where a session sits in the tree
A session with a feature sits under the feature; otherwise under its group; otherwise directly under its initiative. Groups and features stay in their initiative when moved (cross-initiative moves would have to move every descendant). Archived initiatives and groups are left out of the tree with everything under them; closed features stay, for the UI to dim.

## 2026-12-14: Feature status edge cases
Beyond PLAN §1.1: `changes_requested` counts as in review; draft PRs count as not yet in review; closed (unmerged) PRs are ignored when deciding "all merged", and a feature with no live PR is planned.

## 2026-12-14: The `tree` WebSocket message carries no data
`{type:'tree'}` only says "refetch `GET /api/tree`". The tree is small and one fetch keeps a single source of truth. Session status changes already send `session` messages, so the UI refetches the tree on those too instead of the server sending both.

## 2026-12-14: Staying on TypeScript 6
Zo's choice ("let's stick with TypeScript 6 for now"), even though TypeScript 7 (the native compiler) type-checked this repo clean and was 3 to 5 times faster. Revisit when Zo wants to.

## 2026-12-14: Claude Agent SDK adapter shape
One long-lived `query()` per running session, fed by an input queue, so messages can be sent mid-turn and `interrupt()`/`setPermissionMode()` work. `canUseTool` never auto-allows: it emits a `permission` or `question` event and parks the SDK's promise in a map keyed by a request id until `answer()` (the SDK has no timeout; see PLAN risks). AskUserQuestion is answered as `allow` with `updatedInput: {...input, answers}`; "remember" returns the SDK's own `suggestions` as `updatedPermissions`. Interrupt and stop deny whatever is still parked. New sessions pass our session id as `sessionId`, so the engine id is known before Claude replies. The SDK is pinned exactly and only `engines/claude-sdk/` may import it (Biome `noRestrictedImports`).

## 2026-12-14: Default engine is `claude-sdk`; secrets come from `<config>/env`
Zo's tool is for real work, so a fresh install runs Claude, and refuses to start without `CLAUDE_CODE_OAUTH_TOKEN` (or `ANTHROPIC_API_KEY` in api-key mode) rather than failing at the first message. The server reads `~/.config/initiative-workbench/env` itself (the systemd unit already did), so `pnpm start` behaves the same; shell variables win. Tests and the smoke test pin `engine: 'fake'`.

## 2026-12-14: Coverage is reported, not enforced (yet)
`pnpm test` prints a v8 text summary over `packages/*/src` (excluding migrations, the catalogue page and entry files). No thresholds: the React components are covered by the smoke test, which v8 coverage in Vitest doesn't see, so a threshold now would push toward low-value component tests. Revisit once the UI has logic worth unit testing.

## 2026-12-14: Markdown only in the final answer, no syntax highlighting yet
`FinalAnswer` renders Markdown with `react-markdown` + `remark-gfm` (tables, task lists). Nothing else in the UI imports them, so the dependency stays in one design-system component. Working-out text stays plain: it is folded and mostly short. Shiki is deferred: code blocks are monospace without colours until it's worth the bundle size.

## 2026-12-14: A steered turn counts as interrupted
When a new prompt arrives before a turn's `final`, `render/turns.ts` closes the old turn as `interrupted` (no final answer) and starts a new one. Events before any prompt (e.g. a resumed session) go in a leading turn without one.

## 2026-12-15: Design system on shadcn/ui, Tailwind 4 and Lucide
Zo compared the same workbench screen built in Radix Themes, Mantine and shadcn/ui (screenshots in the project files) and picked shadcn/ui. The design system now copies shadcn's new-york-v4 sources into `design-system/ui/` (Button, Badge, Card, Textarea; fetched from the shadcn-ui/ui GitHub repo because the registry host isn't reachable from the build sandbox) and our components wrap them. Styling is Tailwind 4 classes inside the design system only; the hand-written CSS modules and `applyTokens()` are gone. Colours are shadcn's neutral dark palette in `theme.css`, plus four status colours of our own; `tokens.ts` lists the variables for the catalogue. Icons are Lucide, the set shadcn's own components use, re-exported under our names from `icons.ts` (`Icons.Send`, `Icons.Branch`, …) so the set stays small. `check-design-system.ts` now also rejects imports of `radix-ui`, `lucide-react`, `class-variance-authority` and `tailwind-merge` outside the design system, and `className` was already banned there, so Tailwind can't leak into feature code. Biome parses Tailwind directives (`css.parser.tailwindDirectives`).

## 2026-12-15: Scope decisions from Zo's grilling session
Four open questions were answered one at a time (PLAN §8a):
1. **Storage:** the initiative tree lives on the server in the same SQLite database as sessions, not on clients or synced. It follows from the client-server design, where clients are views.
2. **Visible sessions:** only workbench-created sessions are recorded. Importing terminal sessions (possible via `listSessions` and hooks) is deferred to keep v1 simple.
3. **Agent teams:** out of scope, because Zo doesn't use them yet and the SDK has no public teams API.
4. **Branching:** a branch stays in the parent's worktree and shows up as a child node, because a branch is usually "same context, different direction". This replaces my recommendation of a new worktree per fork. Creating a worktree for a branch becomes an explicit option, not the default, so close-and-delete-workspace rarely has app-created worktrees to clean up from branching.
Also added: tree nodes can be **terminal** nodes (an embedded shell) as well as Claude sessions.

## 2026-12-15: Quick idea capture is part of the voice milestone, storage first
Zo wants to capture random ideas in one click, by voice, without breaking focus, and review them later. It reuses M6's recording and cleanup, so it lives in M6. The first iteration only stores ideas (their own `Idea` table, not inbox items, so they don't add to the attention queue) and lists them; how an agent picks one up is left open on purpose.

## 2026-12-15: Mutation testing with Stryker, enforced in CI at 90%
Coverage says a line ran; mutation testing says a test would fail if that line were wrong. Stryker (with its Vitest runner) mutates server logic, the shared contract and the UI's socket and render code, and runs only the tests that cover each mutant. The first run scored 68%. It found real gaps: error bodies the routes never asserted, `markInterruptedSessions` with no test, hub unsubscribe and session broadcast, socket session routing, half the XDG variables, contract enum values, and several turn-building edge cases. New tests raised the score to about 98%. Merging main brought in the Claude SDK adapter and the initiative model, which dropped it to 83%; tests for the organization routes, moves, placement errors and the organization contract brought it back to 93%. The biggest remaining gap is the SDK adapter's interrupt and error paths. The remaining survivors are equivalent mutants (for example `socket?.close()` where the socket always exists), so the CI job runs in parallel with `verify` and fails below 90%. Entry points, wiring and thin I/O wrappers (`main.ts`, `app.ts`, `db/open.ts`, `ui/api/http.ts`) and the fake engine are excluded, because the smoke test, not unit tests, exercises them. It isn't part of `pnpm verify`, which stays fast.

## 2026-12-16: Live text is a draft, and Stop falls back to closing the process
The SDK now streams partial messages (`includePartialMessages: true`). The adapter turns top-level text deltas into a **draft**: the whole block typed so far, sent to the session's subscribers as a `draft` message. Drafts are not stored and carry no seq, so the durable event log is unchanged and a reconnect simply waits for the next delta. Sending the block so far, rather than deltas, means a dropped message can't garble the text. The supervisor clears the draft when the finished text, the turn's final result or a stopped process arrives. Thinking and subagent text are not streamed.
Stop calls `interrupt()`, which keeps the process for the next message. Whether the SDK always ends the turn after an interrupt is still unverified (PLAN risk 10), so if the turn hasn't ended within 5 seconds the supervisor records it as interrupted and closes the process. The next message resumes the conversation. Stop always ends the turn, at worst by restarting Claude Code.

## 2026-12-16: The tree is flat rows from a pure function, refetched on any change
`tree/rows.ts` turns `GET /api/tree` plus the set of collapsed nodes into the rows to draw. Rendering stays a thin map over rows, and the ordering rules (groups, then features, then sessions; Unsorted last and only when it has sessions) are unit- and mutation-tested. The client refetches the whole tree on a `tree` message and on every session snapshot, because status counts are computed on the server. For one person's tree that is cheap and avoids a second, client-side copy of the roll-up rules. Collapsed nodes are remembered per browser, like panel sizes. New initiatives, groups and features are named in place in the tree rather than in a dialog.

## 2026-12-16: Drag and drop uses the browser's own drag events, with the rules in one pure function
Moving nodes uses native HTML drag and drop instead of a library: the tree is a flat list of rows, so a row only needs to know whether the pointer is in its top quarter (drop before), bottom quarter (after) or middle (inside, for nodes with children). Whether a drop is allowed, and what `POST /api/move` it becomes, is decided by `dropMove` in `tree/rows.ts`, which mirrors the server's rules (initiatives only reorder, features stay in their initiative, groups stay in their initiative and never go inside themselves, sessions go anywhere but inside a session). The server still checks every move. Keyboard moving is not done yet.

## 2026-12-16: PR state comes from `gh pr list --head <branch>` run in the repo's folder
The server reads PR state with the GitHub CLI, run with the repo's checkout as the working folder: `gh pr list --head <branch> --state all --json number,url,state,isDraft,reviewDecision,reviewRequests,latestReviews`. gh picks the repo from that checkout's remotes and uses your existing `gh auth login`, so the app stores no GitHub token. Filtering by branch name (not `owner:branch`) also finds PRs opened from a fork. (This uses gh's porcelain, not `gh api` as PLAN first said: one call instead of two, and GitHub's own per-reviewer "latest review", which handles dismissed reviews.) The open PR for a branch wins, otherwise the newest one. GitHub's review decision wins when the branch requires reviews; otherwise any outstanding change request beats approvals. Merged PRs are final; closed ones keep being checked in case the branch gets a new PR. A failed check (no `gh`, offline) leaves the work item unchanged. Polling runs every `prPollMinutes` (at most a day), and adding a work item checks it straight away.

## 2026-12-16: A branch forks the conversation when you click, and copies its history
Branching calls the SDK's standalone `forkSession(id)`, which copies the transcript into a new conversation without starting a process, so the branch is a snapshot of the parent at that moment, even if the parent carries on before the branch's first message. (The alternative, `resume` plus `forkSession: true` on the branch's first `query()`, would fork from whatever the parent had become by then.) The branch then simply resumes its own conversation like any other session. Because the fork is a whole copy, it is refused while the parent is mid-turn, and before the parent has an engine conversation at all. The parent's stored events are copied into the branch with the same sequence numbers (raw engine messages stay with the parent), so the branch shows the conversation it came from and its own turns continue after it.
A branch shares its parent's place (initiative, group, feature, work item) and folder, and the UI nests it under the parent. It can't be dragged on its own; moving the parent moves its branches. A **temporary** branch ("ask aside") is a throwaway side question: same as a branch, labelled "aside", and can be kept later. Archiving takes a session and its live branches out of the tree and stops their processes; nothing is deleted. Restoring brings back exactly what that archive took (branches archived on their own earlier stay archived), puts a top-level session last in its place, and a branch can't be restored while its parent is archived. While a session is being forked, messages to it are refused for that moment, so the branch's copied history and its forked conversation always match. `forkSession` runs inside the server process, so it gets `CLAUDE_CONFIG_DIR` from the app's env file for the length of the copy (forks run one at a time), the same config dir the sessions themselves use. Which message ids `upToMessageId` accepts is still unverified (PLAN risk 2), so branching from an earlier point in the conversation is not offered yet.

## 2026-12-16: Terminal nodes are real shells over the same WebSocket, with output kept only in memory
A terminal node is a session of kind `terminal` (engine `shell`): the tree, archive and ordering treat it like any session, and the main area shows an xterm.js screen instead of the conversation. The server runs one pseudo-terminal per terminal node, with your `$SHELL` in the node's folder and the server's environment (including the app's env file), started when a screen first attaches. Keystrokes, sizes and output travel over the existing WebSocket (`terminal_input`, `terminal_resize`, `terminal_output`). Output is not stored: the server keeps the last 256 KB per terminal in memory and replays it when a screen attaches or reconnects, so the screen is redrawn after a page reload but not after a server restart. When the shell exits, the next keystroke starts a new one. Stop and archive end the shell.
The pseudo-terminal comes from `@lydell/node-pty`, a build of Microsoft's node-pty with prebuilt binaries for Linux, macOS and Windows. Upstream node-pty has no Linux prebuild, so it would need a C++ toolchain at install time, and pnpm blocks install scripts by default. The version is pinned exactly because it is a beta.
A terminal is a shell on this machine for anyone who can reach the server, so the server now refuses to start when `host` is not a loopback address (127.0.0.1, localhost, ::1). This lifts once requests need a bearer token (milestone 7).
Loopback alone isn't enough, because any web page the user opens can send requests to 127.0.0.1. Every `/api` request and WebSocket upgrade now goes through `http/guard.ts`. `Host` must be a loopback name, which stops DNS rebinding. A browser's `Origin`, when sent, must be a loopback page. Changes must be `application/json`, which a page can't send cross-site without a CORS preflight, and the server answers no preflights. The smoke test checks that a forged form-style POST, a cross-site GET and a cross-site WebSocket are all refused.

## 2026-12-16: The inbox is derived from session events by one pure rule, with a dedupe key per item
`inbox/rules.ts` turns each stored event into inbox changes, and `store/inbox.ts` applies them in the same flow that broadcasts the events. A question or permission request opens an item keyed by its request id. It closes when it is answered from the inbox, when the engine cancels it, or when the session's process stops, because then nothing is left waiting for the answer. On boot every open request is expired for the same reason. Each error opens its own item. A turn that finishes cleanly opens one "review" item per session, which reopens on the next clean turn and closes when you send that session another message. Requests can't be marked done, only answered, because the agent stays blocked until then. Snoozing hides an item until a time, and the server treats it as open again once that time passes. The UI refetches every minute to pick that up. Items of archived sessions are left out. Clients get an `inbox` WebSocket message and refetch `GET /api/inbox`, the same pattern as the tree.
The fake engine asks for permission before its tool call when a message contains `[ask]`, so the whole loop (request, card, answer, the turn carrying on) is covered by tests and the smoke test without spending tokens.

## 2026-12-16: Directions are an optional level under an initiative, holding features and sessions
Zo wanted room for several ideas or ways to go inside one initiative, while an initiative with one way keeps its work directly underneath. So a direction is optional: an initiative's features and sessions may sit directly under it or inside one of its directions, and the tree shows directions first. A direction is marked exploring, chosen or dropped; dropped ones are dimmed but kept, so the record of what was tried stays. Groups stay directly under the initiative and never go in a direction, to keep one way of nesting rather than two that overlap. A session's `direction_id` is stored even when it sits in a feature (copied from the feature, and updated when the feature moves), so "everything in this direction" is one query. Archiving a direction takes its features out of the tree and sends its sessions to Unsorted, like archiving a group.

## 2026-12-16: The inbox keyboard keys act on a selected card, and the rules are one pure function
`inbox/keys.ts` maps a key press and the selected item to a command (move, open, answer, done, snooze), so the rules are tested without a browser. Keys only act when a card itself has focus, never while typing in a field inside it, and `i` jumps to the inbox from anywhere except a text field or the terminal. Single letters were chosen over Ctrl shortcuts because the inbox is a queue you work through quickly (Gmail-style: y/n for allow/deny, e for done). "Always allow" lasts, so it has no key and stays a click. Only a single question with options can be answered by a number; several questions or a free-text answer still need the card. After a key answers, snoozes or finishes an item, the selection moves to the next one, so you can keep pressing keys down the queue. Focus only moves to a card when a key in the inbox or the `i` key asks for it, never because the list changed, so a live update can never point stray keys at a permission request.

## 2026-12-16: "Research this" starts a separate side session, not a branch, and reports on the card
A request (question or permission) arrives mid-turn, and a branch can only be forked between turns, so research runs in a new session placed next to the item's session, in the same folder. It gets a prompt built from the item (the questions and options, the tool call and its input, the error, or the latest answer for a review) and is told to only read and look things up. Its latest answer shows on the item's card, and a research session raises no review item of its own, so the inbox doesn't fill with follow-ups. Nothing goes back to the waiting session on its own: "Send to session" (reviews and errors) sends it as a message and "Use research" (a free-text question) fills the answer box, both on a click. Research sessions have their own session kind, `research`, so they stay marked (a tag in the tree, no review items) even after the item they served reopens and drops the link. A card shows whether research is working, answered, or stopped without an answer; only a stopped one can be started again. Listing the inbox reads at most the last 500 message, text and turn-end events of each research session, not its whole history. An item that reopens for new work drops its old research. The fake engine now types a long answer in at most six draft steps, so a research prompt echoed back doesn't take half a minute in the smoke test.

## 2026-12-16: Ideas are captured in a pop-up from the top bar, typed first, with voice to follow
Quick idea capture is a dialog opened by the Ideas button in the top bar or by pressing `n` anywhere outside a text field (the same rule as `i` for the inbox; both now live in `hotkeys.ts`, and neither fires inside a dialog). The box has focus straight away and Ctrl+Enter saves, so an idea takes a few seconds and you are back where you were after Escape. Ideas are rows in SQLite (`ideas`), so they survive restarts, and wait in the same dialog for review: pick up, discard, or back to new; reviewed ones are hidden behind "Show reviewed". Picking up only marks the idea for now: what picking up does (start a session, open an initiative) is decided later, as the plan says. The table already has `raw_transcript`, `source` and `picked_up_by_session_id`, so voice capture and picking up into a session add no migration. Clients get an `ideas` WebSocket message and refetch, like the inbox.

## 2026-12-16: Voice is recorded in the browser and transcribed by whisper.cpp's CLI on this machine
The browser records with `getUserMedia` and turns the sound into a 16 kHz mono WAV itself (`voice/wav.ts`), because that is what whisper.cpp reads; no audio library is needed. The server writes it to a temporary file under the XDG cache, runs `whisper-cli -m <model> -f <file> -l <lang> --no-timestamps --no-prints [--prompt <vocabulary>]` (flags from whisper.cpp's README), and deletes the file whatever happens. The CLI was chosen over a Node binding because it needs no native build and is easy to install on macOS, Linux and WSL2. A missing binary or model gives a 503 that says how to set it up. Any other whisper failure goes to the server log in full and the UI gets a short sentence, since its output is long. A recording stops itself after five minutes, which always fits under the server's size limit, and whisper gets ten minutes to transcribe it. Vocabulary words are held aside while the text is tidied, so spacing and capitals never change how they are spelled.
Two versions are offered, **Tidied** first and **As heard**. Tidying is a pure rule (`voice/tidy.ts`): it drops fillers (um, uh, er…) and whisper's bracketed noises, spells vocabulary words as saved, fixes spacing, capitalises sentences and ends with a full stop. A third, Claude-polished version is left for later, because it costs tokens per recording. Choosing a version only fills the box (composer or idea pop-up); nothing is sent until you send it (confirm-before-send). An idea saved from voice keeps what was heard in `raw_transcript`.
The vocabulary is a small table of words; they go to whisper as `--prompt` and fix their spelling in the tidied text. With the fake engine, transcription returns a fixed sentence, so tests and the smoke test (Chromium's fake microphone) need no model.

## 2026-12-16: "Polish with Claude" is a one-off engine call, only when you press it
The third voice version is Claude rewriting the tidied text: grammar, false starts and misheard words fixed, meaning and wording kept. It costs usage, so it never runs on its own; the button adds the version and picks it, and you can still go back to Tidied or As heard. It goes through the engine adapter's new `complete({ system, prompt, model })`, so only the engine folder imports the SDK. The Claude engine runs one `query()` with `tools: []` (no tools at all), `maxTurns: 1`, `settingSources: []` (no settings or CLAUDE.md), `persistSession: false` (no transcript saved) and thinking off; option names checked against the SDK reference and its types. The model is `voice.polishModel`, default `haiku` (an alias Claude Code resolves to the current Haiku). The transcript is the user message, wrapped in `<transcript>` tags so it can never start with `/` (which Claude Code would run as a command), and the system prompt says it is text to edit, never a request, so dictating "delete everything" polishes the sentence instead of acting on it (and there are no tools to act with). Fences or quotes wrapped around the whole reply are taken off. The vocabulary goes in the system prompt so its spelling survives. A call that takes over a minute is aborted (`abortController`), and a reply that arrives after you discarded the recording or made a new one is ignored. The fake engine answers `Polished: <text>`, so tests spend nothing.

## 2026-12-16: Prompt templates are rows in SQLite, start with five, and only insert text
Templates are buttons above the message box (Wrap up, Review, Add tests, Explain, Open PR). A click adds the template's text after whatever is already typed and puts the cursor in the box; sending stays a separate step (insert-then-confirm), so a template can be adjusted for the session first. They live in a `prompt_templates` table rather than `config.json`, so they can be added, edited and removed in the app (the gear at the end of the row). The five starting templates are inserted by the same migration that creates the table, so they appear once on a fresh or existing database and are never re-added after you delete them. There is no WebSocket message for templates: the editor refreshes the list after each change, which is enough for one person. Templates are plain text for now; placeholders (such as the branch name) can come later if they turn out to be needed.

## 2026-12-16: Closing a workspace archives its sessions and deletes only worktrees the app made
A branch (work item) can get its own worktree from its row: the app runs `git worktree add` into `~/.local/share/initiative-workbench/worktrees/<repo folder>-<repo id>/<branch>`, checking out the branch if it exists, tracking `origin/<branch>` if only the remote has it (a pushed branch or an open PR), or else starting it from the repo's default branch, and records it with `created_by_app`. Git is run with argument lists (never a shell), and the branch name is checked with `git check-ref-format --branch` first. "Close workspace" first shows what will happen: which sessions it archives (linked to the worktree, on a work item that uses it, or running inside its folder) and whether the folder is deleted. Sessions are archived first, the same as the Archive button (processes and terminals stopped), so nothing is writing in the folder while `git worktree remove` deletes it. The folder is checked again after the sessions stop, in case one wrote something in between; then nothing is deleted and the dialog says so. A folder deleted by hand is closed with `git worktree prune`, so git forgets it and the path can be used again. A worktree the app did not create is only closed in the workbench; its folder is never touched. Closing refuses when the folder has uncommitted changes or commits that are on no remote and not in the default branch (a fresh branch in a repo with no remote has none, since its commits are main's). Then the dialog offers a red "Delete anyway", which passes `force` (`git worktree remove --force`). The branch itself is never deleted, so committed work stays in the repo either way. A closed worktree keeps its row with `removed_at`, and the work item lets go of it, so it can get a new worktree later (the same row is reopened, since paths are unique; registering a closed folder again does the same). A closed worktree can't be given to a new work item or linked to a session.

## 2026-12-16: One install script for systemd and launchd; WSL2 is kept up by a logon task
`scripts/install-service.sh` picks systemd (Linux, WSL2) or launchd (macOS) from `uname`, fills in the template in `service/`, and starts the service; `--print` shows the file instead, which is how the tests check both without installing. On macOS it is a LaunchAgent (runs in your login session, so it can use your keychain-backed `gh` and `claude` sign-ins) with `RunAtLoad` and `KeepAlive` only on a crash, so stopping it on purpose sticks. launchd gives programs a bare environment, so the agent records the PATH, and any `XDG_*` folders you set (they decide where the app keeps its data), from when you ran the script. Re-installing waits for launchd to finish unloading the old agent before loading the new one. The app reads its own env file, so neither service file carries secrets. On Windows the server runs inside WSL2, and WSL stops an idle distro shortly after its last Windows-side process exits (the `instanceIdleTimeout` in `.wslconfig`), even with systemd services running. Rather than change a WSL-wide setting, a Task Scheduler task (`service/windows/install-wsl-login-task.ps1`) starts a hidden `wsl.exe -d <distro> --exec sleep infinity` at each logon. It needs no admin rights. It could not be run here (no Windows in CI), so it is the one piece without a test.

## 2026-12-16: Other machines reach the server with one bearer token, carried in a WebSocket subprotocol
A single secret, `IW_SERVER_TOKEN`, lives in the env file next to the other secrets (never `config.json`). The server only starts on a non-loopback host when it is set, and refuses a token under 32 characters or with characters outside `A-Z a-z 0-9 - _` (so it can travel in a subprotocol). Once set, it is required on every `/api` request and the WebSocket, from loopback too: one rule is easier to trust than two, and a local script just sends the header. The static UI is served without it, since it holds no data. Browsers can't set headers on a WebSocket, and a query string ends up in logs, so the page offers two subprotocols, `iw` and `iw-token.<token>`; the server checks the token and answers `iw`, so the token is never echoed back. Tokens are compared as SHA-256 digests with `timingSafeEqual`, so neither timing nor length leaks. The forged-request rules still run first (403 before 401). With a token the loopback Host rule goes (the server is now meant to be reached by other names; the token is what stops DNS rebinding), and a browser `Origin` must be the server's own address. The browser keeps the token in `localStorage`, which is per origin, so each server address has its own sign-in; any 401 brings back the sign-in page. Sessions and shells are started without the token in their environment, though as the same user they could still read it from the env file; the token guards against other machines, not against the app's own agents. Transport security is left to the network: the docs say to use Tailscale or an SSH tunnel rather than adding TLS to the server.

## 2026-12-16: Switching servers opens the other server's own page
Each server already serves its own UI, and the browser keeps each server's token apart (localStorage is per origin). So the switcher is a list of addresses kept in the browser, and "Open" just loads that address: no cross-server requests, no CORS, no tokens for one server held by another's page, and nothing new on the server. The cost is that the list is per server address too, so you add your servers once on each. A single window that talks to several servers at once can come with the desktop wrapper, if it is wanted.

## 2026-12-16: The desktop window is a thin Tauri shell that loads the server's page
The server already runs at login as a service and serves the UI, so the window doesn't bundle or start it: a second copy of the server, or a sidecar to keep in step with the service, would be more to go wrong. The window first shows a small local page while Rust checks that the server accepts connections (a plain TCP connect every 2 seconds: a fetch from the app's secure page to an `http://` server would be blocked as mixed content), then navigates to the server's page. The window has no address bar or back button, so it keeps only the app's pages and the server's origin; any other link, or a new-window request, opens in the system browser (the opener plugin, called from Rust only). That page is remote content to Tauri and is granted no capabilities, so it can't reach any native API; it works exactly as in a browser, including the token sign-in and the Servers list. Which server to open comes from `desktop.json` (`server`), else the local server's `config.json` host and port, else `127.0.0.1:4317`; the address is cut to its origin and must be http(s). It lives in `desktop/`, outside the pnpm workspace, so `pnpm verify` still needs no Rust; its own CI job runs `cargo test`. Tauri 2 was the current major version (2.x on crates.io) when this was written.
