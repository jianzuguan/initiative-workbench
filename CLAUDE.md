# Initiative Workbench: notes for agents

A personal app for running many Claude Code agents, organized around initiatives. Read `docs/PLAN.md` for the design, `docs/DECISIONS.md` for why things are the way they are, and `docs/GLOSSARY.md` for the words to use (in code, UI and docs).

## Definition of done

Run `pnpm verify` before you say any work is done, and paste its last line (`verify passed: …`) in your summary or PR.

- It runs typecheck, lint (Biome), unit tests (Vitest), the UI build, and the end-to-end specs (`pnpm e2e`, Playwright Test), which boot the real server and drive the UI in headless Chromium.
- `pnpm verify:quick` (typecheck, lint, tests) is for the inner loop only.
- `pnpm test:mutation` (Stryker, about a minute) checks the tests catch small bugs; CI fails below a 90% mutation score. When you add logic, run it and add tests for any surviving mutant that is a real gap. The HTML report is `test-results/mutation/index.html`.
- Never skip, delete or weaken a test to get green. Fix the cause.
- Tests ship in the same PR as the runtime code they cover. Don't open a code PR and leave its tests for later.
- End-to-end specs live in `e2e/`, one file per feature path (`tree.spec.ts`, `inbox.spec.ts`…). A feature PR adds or extends its spec in the same PR; CI runs each spec as its own job and uploads its videos (`test-results/e2e/<test>/video.webm`) and screenshots as PR evidence. Use `test`, `expect` and `createSession` from `e2e/fixtures.ts`: every test gets its own server and fails on any console error.
- Write specs the way `pnpm lint` checks them: await every action, assert with `await expect(locator).toBe…()` (it retries), find elements with `getByRole`/`getByLabel`/`getByText`/`getByTestId`, no CSS selectors, fixed sleeps, `waitForFunction`, `test.only`/`skip`/`fixme` or `node:assert`. The custom rules are in `e2e/lint/*.grit`.
- If `pnpm e2e` can't find Chromium locally, set `CHROMIUM_PATH` to an installed Chrome/Chromium, or run `pnpm exec playwright install chromium`.
- `pnpm format` applies Biome's formatting and import ordering.
- A PR that changes the UI carries evidence: a UI diagram marking the change, screenshots, and videos of the changed flow and of the main flows (`e2e/walkthrough.spec.ts`); see the `pr` skill.

## Layout

- `packages/shared`: Zod schemas and types only (the contract). No Node or browser APIs.
- `packages/server`: Node server. `ui → shared ← server`; the UI never imports server code.
  - Only `src/engines/<engine>/` may import an engine SDK (e.g. `@anthropic-ai/claude-agent-sdk`).
  - Every on-disk path comes from `src/paths.ts` (XDG). Don't write anywhere else.
  - Pure rules (`supervisor/status.ts`, later `inbox/rules.ts`) hold the logic; keep them pure and unit-tested.
- `packages/ui`: React + Vite. All conversation rendering rules live in `src/render/`.
  - **Design system** (`src/design-system/`): every colour, spacing value and component the UI draws. Feature code imports from `design-system/index.ts` only: no raw `<button>`/`<textarea>`/headings, no `className`/`style`, no hex colours, no `.css` files outside it (`scripts/check-design-system.ts` enforces this in `pnpm lint`).
  - Need something new? Add the component to the design system, export it from `index.ts`, and add an entry in `design-system/catalogue/entries.tsx` (a unit test fails otherwise). Built on shadcn/ui + Tailwind 4 + Lucide: shadcn sources live in `design-system/ui/`, light and dark colours in `theme.css` (mirrored in `tokens.ts` for the catalogue; custom themes set the same variables, see `packages/shared/src/theme.ts`). Check new UI in both modes. Only the design system may use Tailwind classes or import `radix-ui`, `lucide-react`, `class-variance-authority` or `tailwind-merge`.
  - The catalogue is at `/design-system.html` (`pnpm dev` or the running server); `e2e/design-system.spec.ts` screenshots it to `test-results/design-system.png`.
- `examples/plugins/`: plugins to copy (docs/plugins.md); `e2e/plugins.spec.ts` runs them. What plugins see is `packages/shared/src/plugins.ts`: a published contract, so add to it but don't change or remove fields.
- `desktop/`: the Tauri desktop window (Rust), outside the pnpm workspace. It only opens the server's own page; it gets no Tauri capabilities. `pnpm build:desktop` builds its macOS and Windows installers (on GitHub runners; `--here` for this machine). `cargo test --manifest-path desktop/Cargo.toml` runs its tests (CI job `desktop`; needs `libwebkit2gtk-4.1-dev`).
- `docs/`: every document. Only README.md and CLAUDE.md live at the root.

## Conventions

- TypeScript runs directly in Node (type stripping): use `.ts` import extensions, no enums, no parameter properties, no namespaces.
- Tests use the fake engine (`engines/fake.ts`) and `:memory:` SQLite. Tests must not spend tokens or need credentials.
- Schema change: edit `packages/server/src/db/schema.ts`, then `pnpm --filter @iw/server db:generate --name <what>`. Commit the generated migration.
- Small readable modules; no abstractions nobody asked for. Log non-obvious choices in `docs/DECISIONS.md`.
- Opening a PR: use the `pr` skill in `.claude/skills/pr/`.
