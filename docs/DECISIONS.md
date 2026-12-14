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
