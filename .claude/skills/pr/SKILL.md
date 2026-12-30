---
name: pr
description: Use when opening a pull request or writing a PR body in this repo. Verifies the work, pushes a branch, and writes a body that is fast to review (summary visual, evidence, merge danger).
---

# Opening a PR

1. **Verify first.** Run `pnpm verify` (see docs/PLAN.md §8). If it fails, fix it; never skip, delete or weaken a test to get green. Keep the last lines of the passing output for the Evidence section. Before milestone 1 lands there is no `pnpm verify`: say so under Evidence instead of inventing output.
2. **Log decisions.** If the change made a non-obvious choice, add an entry to `docs/DECISIONS.md` in the same PR.
3. **Branch and push.** One branch per PR, named `claude/<short-topic>`. Small commits with plain messages.
4. **Measure size.** Run `scripts/pr-size.sh` for the Size section.
5. **Write the body** with the template below, then open the PR against `main`.

## Template

```markdown
## Summary

<one or two sentences, then the smallest visual that makes the point: diagram, diff-sketch, or tree>

## Evidence

- **Before:** <failing test, error output, or screenshot>
  **After:** <`pnpm verify` summary, passing test, or screenshot>

## Size

<output of scripts/pr-size.sh>

<one line: what dominates, e.g. "Mostly tests and the lockfile; 240 lines of runtime code">

## Merge Danger

**Door:** <one-way or two-way>

<optional: why>

**Blast Radius:** <one word, e.g. none, ui, server, schema, engine>

<optional: what could break>

## Decisions

<links to docs/DECISIONS.md entries added, or "None">
```

Skip preambles and keep prose brief. Use the project's own terms from docs/PLAN.md (initiative, group, feature, work item, session, branch session, inbox item, engine adapter).

## Summary: pick the smallest view

Use one, sometimes two. Place each visual next to the sentence it supports, and keep only the files, calls, states and boundaries the reviewer needs.

- **Pseudocode** for logic:
  ```text
  on(turn end)
    if result is success and last block is text
      mark it final
  ```
- **Call tree** for runtime flow:
  ```text
  POST /sessions/:id/messages
    supervisor.send
      adapter.send
        inputQueue.push
  ```
- **Component tree** for UI, with the state and module boundaries that matter:
  ```text
  <ConversationPanel> (packages/ui/src/conversation)
    useSessionEvents()
    <Turn>
      <WorkingOut folded />
      <FinalAnswerCard />
  ```
- **File tree** for layout or a broad refactor (shallow, with one-line roles).
- **Mermaid** for interaction or data flow between UI, server, supervisor and engine.
- **`diff` sketch** when the surrounding shape already exists and the point is what changed (works for component trees, file trees, call trees and control flow):
  ```diff
   supervisor.send
     adapter.send
  +    raw = store(rawEvent)
  +    normalize(raw)
  ```
- **Whole code block** only when most of it is new or the reviewer needs a copyable shape (for example a new Zod schema in `packages/shared`).

## Evidence

For a change to the UI, show it with a diagram of the UI that marks what changed, screenshots, and the video Playwright recorded of the changed flow (CI's `e2e-<spec>` artifact, or `test-results/e2e/<test>/video.webm` locally). The `walkthrough` spec records the main flows (add a node, add a nested node, add a terminal, start a chat); include its video too. If no spec covers the flow yet, add one in this PR (see CLAUDE.md). For the PR body, convert videos (`ffmpeg -i video.webm flow.mp4`, and a GIF to show inline), commit them under `docs/evidence/<topic>/`, and show them on an evidence page (below). Otherwise, best to worst: test or command output; the exact test that failed before and passes now, as pseudocode. Changes to `engines/claude-sdk/` should show a normalizer test over a recorded fixture.

**Evidence page.** Don't put images or videos in the PR body. A cloud session's GitHub connection rewrites them when it saves the body: the `!` is dropped and the URL is wrapped in backticks, so GitHub shows text. Links to videos break the same way. Instead:

1. Add `docs/evidence/<topic>/README.md`, which embeds each image and GIF by relative path, `![UI diagram](ui-diagram.png)`, with a line on what it shows, and links the videos, `[mp4](flow.mp4)`. `docs/evidence/node-model/README.md` is one to copy.
2. Link the page from the PR body, pinned to the commit: `[Screenshots and videos](https://github.com/jianzuguan/initiative-workbench/blob/<sha>/docs/evidence/<topic>/README.md)`.

Saving a body from a cloud session also breaks images that someone added by hand, so if the body has any, say so instead of editing it.

## Size

Run `scripts/pr-size.sh` (base defaults to `origin/main`; fetch it first) and paste its output as-is. It's a table with one row per category; GitHub shows the added counts in green and removed counts in red. It splits added/removed lines by category so the reviewer knows where the real reading is:

| Category | What counts |
|---|---|
| Runtime code | code that runs in the app: `packages/*/src/**` (server, UI, shared contract), the UI's `index.html`, and the desktop window (`desktop/src/**`, `desktop/dist/**`) |
| Support code | code that never runs in the app: `scripts/**` (verify, PR tooling), tool configs like `vite.config.ts`, `drizzle.config.ts`, other `.ts`/`.sh` outside `src` |
| Tests | `test/` folders, `*.test.ts(x)`, `e2e/**` |
| Documentation | other `.md` files (`docs/`, README) |
| Agent instructions | `.claude/**`, `CLAUDE.md` |
| Config, build and CI | `.github/`, `service/`, `*.json`, `*.yaml`, `*.toml`, `tsconfig*`, dotfiles |
| Generated | `pnpm-lock.yaml`, `Cargo.lock`, `migrations/` (skim, don't review) |

Follow the table with one line on what dominates. If runtime code is over ~400 added lines, say why it couldn't be split.

## Merge Danger

- **Two-way door:** cheap to roll back (most UI and server code).
- **One-way door:** hard to undo: database migrations that drop or rewrite data, changes to stored event formats, anything that deletes worktrees or files. Say what a rollback would need.
- **Blast radius:** think about every consumer: the shared contract (`packages/shared`) affects server and UI at once; the engine adapter affects every session; migrations affect existing databases.

## Creating the PR

`gh api repos/{owner}/{repo}/pulls -f title=... -f head=claude/<topic> -f base=main -F body=@body.md`. Title in sentence case, saying what changes for the user.

Credits: adapted from Matt Pocock's `pr` skill (MIT, github.com/mattpocock/skills), whose summary visuals come from Dex Horthy's `show-me` skill (HumanLayer).
