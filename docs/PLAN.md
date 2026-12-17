# Initiative Workbench: plan

Status: **draft, awaiting Zo's approval.** No code is written until this is approved.

Open questions from the thread are answered here with my defaults (marked **[default]**). Change any of them and I'll update the plan.

| #   | Question                          | Default used in this plan                                                                                                                                                                            |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Repo                              | `jianzuguan/initiative-workbench` (created by Zo)                                                                                                                                                    |
| 2   | Which background service first    | **[default]** WSL2 systemd user unit in M1; macOS launchd in M7                                                                                                                                      |
| 3   | Permission policy                 | **[default]** Respect Claude Code settings (allow/deny rules via `settingSources`); only undecided calls go to the inbox, waiting with no timeout; per-session permission mode switchable at runtime |
| 4   | When "ready for review" is raised | **[default]** One open review item per session, refreshed on each finished turn, never stacked                                                                                                       |
| 5   | "Research this" result            | **[default]** Attached to the original inbox item with a one-click "send to parent"; nothing reaches an agent without confirmation                                                                   |

---

## 1. Data model (SQLite via Drizzle)

Changes from the brief: **Feature** and **WorkItem** added (Zo's later requirement), **PromptTemplate** added (quick actions), worktree provenance tracked so cleanup only removes what the app created, raw events kept beside normalized ones, inbox items carry a dedupe key.

```
Initiative     id, slug, name, description, order, cwd (default $XDG_DATA_HOME/initiative-workbench/initiatives/<slug>/),
               created_at, archived_at
Direction      id, initiative_id, name, description, state (exploring|chosen|dropped), order,
               created_at, archived_at                          -- one of several ways an initiative might go
Group          id, initiative_id, parent_group_id?, name, order, archived_at
Feature        id, initiative_id, direction_id?, name, description, order,
               status_override?   -- null = derived (see §1.1)
               created_at, closed_at
Repo           id, path (main checkout), remote_url?, default_branch, label
Worktree       id, repo_id, path, branch, label,
               created_by_app (bool), created_at, removed_at       -- independent of any owner
WorkItem       id, feature_id, worktree_id?, repo_id, branch,
               stacked_on_work_item_id?, pr_number?, pr_url?,
               pr_state?  (draft|open|review_requested|changes_requested|approved|merged|closed),
               pr_checked_at?, order
Session        id, engine, engine_session_id, initiative_id,
               direction_id?, group_id?, feature_id?, work_item_id?, -- where it lives in the tree
               parent_session_id?, fork_point_message_id?,
               kind (main|branch|temp|terminal), title, cwd,    -- terminal: a shell node (see §9, M4)
               permission_mode, model?,
               status (idle|working|needs_input|ready_for_review|done|failed|stopped),
               order, created_at, closed_at, archived_at
SessionWorktree session_id, worktree_id                              -- many-to-many
Event          id, session_id, seq, raw_event_id?, type, body_json, created_at   -- unique (session_id, seq)
RawEvent       id, session_id, engine, raw_json, created_at          -- 1 raw : 0..n normalized
InboxItem      id, session_id, event_id?, type (question|permission|error|review|research_result),
               dedupe_key, summary, payload_json,
               state (open|snoozed|done), snoozed_until?, created_at, resolved_at?,
               research_session_id?                                 -- side session started by "research this"
PromptTemplate id, name, body (markdown), hotkey?, show_in_composer, order
Idea           id, text (the refined version kept), raw_transcript?, source (voice|typed),
               state (new|picked_up|discarded), picked_up_by_session_id?,
               created_at, reviewed_at?                             -- quick idea capture (M6)
VocabularyTerm id, term, hint?
Setting        key, value_json                                     -- auth mode, server token, layout etc.
```

### 1.1 Derived status

- **Session status** comes from engine events (§3): `working` while a turn runs, `needs_input` while any inbox question/permission for it is open, `ready_for_review` after a clean turn end, `failed` on error result, `done` when closed.
- **Feature status** = `status_override` if set, otherwise the most advanced of:
  needs_input (any session) → working (any session) → PR ready for you (any work item `review_requested` / `approved`) → in review (any PR `open`) → merged (all work items merged) → planned.
- PR state is polled with the `gh` CLI per work item (M3; `gh pr list --head`, see DECISIONS), never a webhook in v1.
- **Tree roll-ups**: every node shows counts per status of its descendants, computed server-side and pushed over the WebSocket.

## 2. Engine adapter (`packages/server/src/engines/types.ts`)

Everything above this interface is engine-agnostic. The normalized event union (`EngineEventBody`) lives in `packages/shared/src/events.ts` because the UI renders it; the adapter interface lives in the server because only the server runs engines, and raw messages never go over the wire. (Changed after the M1 architecture review: a per-session handle instead of one global listener, and fork folded into `resume`.)

```ts
export interface EngineAdapter {
  readonly id: string; // 'fake' | 'claude-sdk' | later CLI backends
  start(spec: SessionSpec, onBatch: (batch: EngineBatch) => void): Promise<EngineSession>;
}

export interface EngineSession {
  readonly engineSessionId: string;
  send(text: string): Promise<void>;
  interrupt(): Promise<void>;
  answer(requestId: string, response: AnswerPayload): Promise<void>;
  setPermissionMode(mode: PermissionMode): Promise<void>;
  stop(): Promise<void>; // ends the process; resumable later
}

export type SessionSpec = {
  sessionId: string;
  cwd: string;
  additionalDirectories: string[];
  permissionMode: PermissionMode;
  model?: string;
  resume?: { engineSessionId: string; fork?: { upToMessageId?: string } }; // fork = branch session
};

/** One raw engine message (stored verbatim) and the 0..n events it normalizes to. */
export type EngineBatch = { raw: unknown; bodies: EngineEventBody[] };

export type AnswerPayload =
  | { kind: 'permission'; decision: 'allow' | 'deny'; message?: string; remember?: boolean }
  | { kind: 'question'; answers: Record<string, string> };
```

`EngineEventBody` types: `status`, `user_message`, `text`, `thinking`, `tool_call`, `tool_result`, `question`, `permission`, `final`, `error`, `meta`. See `packages/shared/src/events.ts`.

Event pipeline: `adapter → SessionSupervisor.record → store.appendEvents (one transaction, assigns seq) → hub → UI`. A reconnecting UI subscribes with `afterSeq` and gets the rest replayed, then live, with no gap. Partial text is broadcast live as a `draft` message (the block so far, not a delta) without a seq and not stored; only completed text is.

- The two planned CLI backends fit: stream-json emits the same message shapes; the PTY backend would produce `tool_call`/`permission` from hooks and `text` from the transcript file.

## 3. SDK message → event normalization

Verified against `@anthropic-ai/claude-agent-sdk@0.3.346` type definitions (current npm release, 2026-12-14).

| SDK message (`type` / `subtype`)                                                         | Normalized event                             | Notes                                                                                  |
| ---------------------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------- |
| `system` / `init`                                                                        | `meta:init` + `status:idle`                  | Gives `session_id`, `cwd`, `tools`, `model`, `apiKeySource` (used to assert auth mode) |
| `system` / `session_state_changed` (`idle`/`running`/`requires_action`)                  | `status`                                     | Primary source of working/idle                                                         |
| `stream_event` (partial deltas) | live `draft` message (not an event, not stored) | Top-level text blocks only; the finished block still arrives as `text` |
| `assistant` → content block `text`                                                       | `text` (`partial: false`)                    | `parent_tool_use_id != null` ⇒ `fromSubagent: true`                                    |
| `assistant` → `thinking`                                                                 | `thinking`                                   | Folded with working-out                                                                |
| `assistant` → `tool_use`                                                                 | `tool_call`                                  |                                                                                        |
| `assistant` with `error` set (`rate_limit`, `authentication_failed`, `billing_error`, …) | `error`                                      | Auth errors also raise an inbox `error` item                                           |
| `user` → content block `tool_result`                                                     | `tool_result`                                |                                                                                        |
| `user` (echo of our prompt / replay)                                                     | not emitted (stored raw only)                | We already store the prompt we sent                                                    |
| `result` / `success`                                                                     | `final` (`result:'success'`, cost, duration) | Triggers review item                                                                   |
| `result` / `error_during_execution`, `error_max_turns`, `error_max_budget_usd`, …        | `final` (`result:'error'`) + `error`         | Raises inbox `error`                                                                   |
| `canUseTool('AskUserQuestion', input)` callback                                          | `question`                                   | Answer = `allow` with `updatedInput: {...input, answers}`                              |
| `canUseTool(other, input, {decisionReason, blockedPath, suggestions})` callback          | `permission`                                 | Answer = `allow`/`deny`; "remember" returns `suggestions` as `updatedPermissions`      |
| `system` / `permission_denied`                                                           | `meta:notification`                          | Auto-denied by rule/mode; shown in working-out                                         |
| `system` / `compact_boundary`                                                            | `meta:compact`                               |                                                                                        |
| `system` / `api_retry`                                                                   | `meta:retry`                                 |                                                                                        |
| `system` / `task_started`, `task_progress`, `task_updated`, `task_notification`          | `meta:task`                                  | Subagents / background bash; drill-in list later                                       |
| `tool_progress`, `tool_use_summary`                                                      | `meta:notification`                          |                                                                                        |
| anything else                                                                            | stored in `RawEvent` only                    | Re-parse later if needed                                                               |

## 4. How the SDK is driven (verified option names)

- One long-lived `query({ prompt: AsyncIterable<SDKUserMessage>, options })` per running session, fed by an input queue (streaming input). This allows sending while a turn runs and `query.interrupt()` / `query.setPermissionMode()`.
- Options used: `cwd`, `additionalDirectories`, `settingSources: ['user','project','local']`, `canUseTool`, `permissionMode`, `includePartialMessages: true` (stream events feed the live draft and are not stored), `systemPrompt: { type:'preset', preset:'claude_code' }`, `env`, `model`; plus `sessionId`, `resume`, `forkSession`, `resumeSessionAt`. Checked against the 0.3.347 type definitions. Stopping uses `query.close()`, so no `abortController`.
- New session: pass our own `sessionId` so the engine id is known before the first message.
- Resume after server restart: `resume: engineSessionId`.
- **Branch**: the standalone `forkSession(parentEngineId)` copies the conversation when you branch (a snapshot, no process); the branch then resumes its own copy. `resume` + `forkSession: true` + `resumeSessionAt` is still supported by the adapter for forking at an earlier point once that is verified (DECISIONS 2026-12-16).
- Idle sessions: the process is closed after N minutes idle and resumed on next send, so dozens of sessions don't hold dozens of processes.
- Auth: server refuses to start if `ANTHROPIC_API_KEY` is set and `auth.mode != 'api-key'`. In `oauth` mode the server starts signed out if need be; Claude Code's own login (`~/.claude`, made in the app or with `claude auth login`) or `CLAUDE_CODE_OAUTH_TOKEN` is used (DECISIONS 2026-12-17). `init.apiKeySource` is checked to confirm.

## 5. Output rendering rule (one module: `packages/ui/src/render/turns.ts`)

Per turn: **prompt → working-out (folded) → final answer card**. The final answer is the last top-level text block of the turn, and only when the turn ended with `final:success` (not interrupted, errored, or steered by a new message). Everything else in the turn goes in the dimmed, expandable working-out row. Pure function over `Event[]`, unit-tested, so the styling can change without touching logic. (Same rule as AgentsInTheCloud's transcript projection.)

## 6. Storage locations (XDG Base Directory spec, on Linux/WSL2 and macOS alike)

Every path honours the XDG env var if set, otherwise the default below. One module, `server/src/paths.ts`, owns them all.

| What                                                           | Path                                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Config (`config.toml`: auth mode, port, bearer token, servers) | `$XDG_CONFIG_HOME/initiative-workbench/` → `~/.config/initiative-workbench/`     |
| SQLite database, prompt templates, whisper models              | `$XDG_DATA_HOME/initiative-workbench/` → `~/.local/share/initiative-workbench/`  |
| Per-initiative working folders (default session cwd)           | `~/.local/share/initiative-workbench/initiatives/<slug>/`                        |
| App-created worktrees (when the app creates one)               | `~/.local/share/initiative-workbench/worktrees/<repo>/<branch>/`                 |
| Logs, PID/lock file                                            | `$XDG_STATE_HOME/initiative-workbench/` → `~/.local/state/initiative-workbench/` |
| Temp audio, build caches                                       | `$XDG_CACHE_HOME/initiative-workbench/` → `~/.cache/initiative-workbench/`       |

Nothing is written anywhere else, apart from Claude Code's own `~/.claude/` (session transcripts), which the SDK manages.

## 7. Folder layout

```
initiative-workbench/
  README.md  CLAUDE.md
  docs/              # PLAN.md, DECISIONS.md and any other documents
  .claude/skills/    # repo skills for agents (e.g. pr)
  package.json  pnpm-workspace.yaml  tsconfig.base.json  .nvmrc (Node 24 LTS)
  packages/
    shared/            # the contract: zod schemas + types
      src/engine.ts      # adapter interface + EngineEvent
      src/api.ts         # HTTP request/response schemas
      src/ws.ts          # WebSocket message schemas
      src/domain.ts      # Initiative, Session, InboxItem… DTOs
    server/
      src/main.ts        # boot: config, auth check, db, http, ws
      src/paths.ts       # XDG paths (the only place paths are decided)
      src/config.ts      # config file + env, auth mode
      src/db/schema.ts   # drizzle tables
      src/db/migrations/ # drizzle-kit generated SQL
      src/http/          # Hono routes, one file per resource
      src/ws/hub.ts      # broadcast events to UI clients
      src/supervisor/    # SessionSupervisor (one per session), retry helper
      src/engines/claude-sdk/  # adapter.ts, normalize.ts, input-queue.ts
      src/inbox/         # rules: create/dedupe/snooze/resolve
      src/features/      # derived status, gh PR polling (M3)
      src/voice/         # whisper + cleanup (M6)
      test/
    ui/
      src/main.tsx  src/App.tsx
      src/layout/        # panel layout (react-resizable-panels), persisted
      src/tree/  src/inbox/  src/conversation/  src/composer/
      src/render/turns.ts   # the one rendering-rules module
      src/api/           # TanStack Query hooks + WS client
  service/
    systemd/initiative-workbench.service
    launchd/ (M7)
    windows/ (M7: wsl.conf notes, login task)
```

## 8. Verification (so agents can check their own work)

One command, `pnpm verify`, is the definition of "done" for any change, for humans and agents alike. It runs, in order, failing fast:

1. `pnpm typecheck`: `tsc -b` across all packages (strict mode).
2. `pnpm lint`: Biome (lint + format check, one fast tool, no plugin tree; the e2e specs get its Playwright rules and a few GritQL rules).
   (`pnpm verify:quick` runs only steps 1 to 3.)
3. `pnpm test`: Vitest unit tests (supervisor, adapter normalization, inbox rules, render/turns).
4. `pnpm build`: server bundle + Vite UI build.
5. `pnpm e2e`: Playwright Test specs in `e2e/`, one per feature path. Each test boots its own real server (fake engine, temp XDG home and SQLite, random port) and drives the built UI in headless Chromium; a console error fails it. Every test records a video in `test-results/e2e/`, and CI runs each spec as its own job so a PR can link the video of the flow it changed. `pnpm lint` checks the specs with Biome's Playwright rules plus `e2e/lint/*.grit`.

Supporting pieces:

- **CLAUDE.md** in the repo root tells agents: run `pnpm verify` before saying work is done; paste the summary line; never skip or delete a failing test to get green; use the fake engine for tests (no tokens spent).
- **Fake engine adapter** (`engines/fake.ts`) that replays scripted `EngineEvent` sequences, so every layer above the adapter is testable without Claude. Recorded raw SDK fixtures (`test/fixtures/*.jsonl`) test the real normalizer.
- **GitHub Actions** runs `pnpm verify` on every push and PR (Ubuntu, Node LTS).

## 8a. Scope decisions (Zo, 2026-12-15)

- **Storage**: the initiative tree lives on the server, in the same SQLite database as sessions and events. Clients read and change it only through the server API. No sync.
- **Which sessions appear**: only sessions the workbench creates (Claude sessions and terminal nodes). Sessions started in an ordinary terminal are out of scope for now.
- **Agent teams**: out of scope until the Agent SDK supports them; use them in a terminal.
- **Branching**: same worktree as the parent, shown as a child node (see M4).
- **Layout**: left column split vertically, tree (initiatives and their nodes) on top and the inbox below; the selected session's history and input box in the middle. The inbox is a queue of cards, each saying what it needs: a Claude session waiting for input, or finished work waiting for review. **Window layout reference: [Herdr](https://herdr.dev)**: a left sidebar with workspaces (our initiatives) on top and agents needing attention below, and the selected agent filling the rest. Use it for the window layout only; everything visual comes from our design system (shadcn/ui).

## 9. Milestones (updated with the new requirements)

1. **Skeleton**: monorepo, **`pnpm verify` + CI + CLAUDE.md (§8)**, shared contract, Hono + ws server, SQLite + migrations, WebSocket event stream (with a fake "echo" adapter to prove the pipe), UI shell with the 4 panels and saved layout, systemd user unit + instructions, auth-mode startup check.
2. **Sessions**: Claude SDK adapter, create/start/send/stop/interrupt, live streaming, final-answer card + folded working-out, survive server and UI restart.
3. **Organization**: initiatives, **directions** (exploring / chosen / dropped, each with its own features and sessions), groups, **features + work items**, drag ordering, expand/collapse/collapse-others, repos + worktrees attached to sessions, PR state via `gh`, feature status badges and roll-ups.
4. **Branching**: fork, temp vs persistent, archive, parent links. A branch **stays in the parent's worktree** by default (same directory and context, Zo's choice) and appears as a **child node** under its parent in the tree; moving a branch to a new worktree is an explicit later option. **Terminal nodes**: a tree node can be a shell (xterm.js in the UI, a pseudo-terminal on the server) as well as a Claude session; it counts as a workbench-created session. Done: kind `terminal`, output kept in memory only (DECISIONS 2026-12-16).
5. **Inbox**: questions/permissions/errors/review items, answer/snooze/jump, keyboard flow, "research this". First part done: items, answer/snooze/done/jump (DECISIONS 2026-12-16). Keyboard flow done (j/k, Enter, y/n, 1–9, e, s; i jumps to the inbox). "Research this" done: a side session next to the item's session looks into it, its answer shows on the card, and "Send to session" / "Use research" pass it on only when clicked.
6. **Voice**: recording, whisper.cpp, vocabulary, three-version cleanup, confirm-before-send.
   - **Quick idea capture** (Zo's request): one click or a global hotkey opens a small pop-up with the same voice input and cleanup, so a passing idea can be spoken, refined and saved without leaving the current work. First iteration only stores it safely (an `Idea` row in SQLite, so it survives restarts) and lists ideas for review later: new, picked up, discarded. How an idea gets picked up (start an agent in a new initiative, or land as an inbox item) is decided later. Typed capture done: the Ideas button or `n` opens the pop-up, Ctrl+Enter saves, and ideas wait there for review (DECISIONS 2026-12-16). Voice input done in the composer and the pop-up: whisper.cpp, vocabulary, Tidied and As heard versions, confirm-before-send (DECISIONS 2026-12-16). The Claude-polished third version is done too, on request only (DECISIONS 2026-12-16).
7. **Polish & actions**: **prompt-template buttons** (Wrap up etc., insert-then-confirm; done, DECISIONS 2026-12-16), **close & delete workspace** (removes only `created_by_app` worktrees, refuses dirty/unpushed unless forced, archives sessions) (done, with app-made worktrees per branch, DECISIONS 2026-12-16), launchd + Windows login task (done, DECISIONS 2026-12-16), bearer token for other machines (done, DECISIONS 2026-12-16), multi-server switching (done: a Servers list that opens each server's own page, DECISIONS 2026-12-16), Tauri wrapper (done: a thin window that loads the server's page, DECISIONS 2026-12-16).

Prompt templates and workspace cleanup could move earlier (after M4) if you want them sooner.

## 10. Risks and unconfirmed capabilities

1. **AskUserQuestion answer shape.** Implemented in M2 as `allow` + `updatedInput: {...input, answers}` (answers keyed by question text, multi-select comma-joined). Confirmed against the 0.3.347 types: `AskUserQuestionInput` has an optional `answers` field documented as "User answers collected by the permission component". **Not yet confirmed live**: the M2 adapter is tested only against a fake `query()`, because CI has no token. First live run should ask a question and check the answer reaches Claude.
2. **Fork point.** `resumeSessionAt` and `forkSession(..., { upToMessageId })` exist; which message ids are valid (assistant uuid vs user uuid) needs a live test. The adapter passes `upToMessageId` straight through as `resumeSessionAt`.
3. **Process per session.** Each running session spawns a Claude Code process. Many concurrent sessions = real memory use. Mitigation: idle shutdown + resume (§4).
4. **SDK churn.** The SDK is on 0.3.x and moves weekly. Pinned exactly (0.3.347 in M2); all SDK-specific code lives in `engines/claude-sdk/`, and a Biome `noRestrictedImports` rule rejects SDK imports anywhere else, so upgrades touch one folder.
5. **Subscription token + concurrency.** Many agents on one subscription will hit rate limits; surfaced as `error` with `retryable`, retry helper backs off. Not avoidable.
6. **Permission prompts never time out** (documented). A forgotten inbox item blocks that agent forever; overview shows it as needs_input so it stays visible.
7. **WSL2 systemd** requires `systemd=true` in `/etc/wsl.conf` and the distro to be running; documented in M1, Windows login task in M7.
8. **whisper.cpp CUDA in WSL2** build varies by driver; CPU fallback. Alternative worth trying: NVIDIA's streaming Nemotron ASR (as used by AgentsInTheCloud) for live text.
9. **`gh` PR polling** needs `gh` authenticated on the server machine; without it, feature status falls back to session-derived only.
10. **Unverified live behaviour (M2).** Not exercised against a real session yet: that `init.apiKeySource` reads `none`/oauth with the token; that `session_state_changed` arrives (it may need a newer Claude Code); that `interrupt()` ends the turn with an `error_during_execution` result (the adapter maps the next result after an interrupt to `interrupted`); if it doesn't within 5 seconds, the supervisor closes the process instead; and that a new session's `sessionId` must be a UUID (ours are).
