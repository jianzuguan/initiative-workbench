# Initiative Workbench

**Run a dozen Claude Code agents without losing track of any of them.**

You start one agent on a bug, another on a refactor, a third researching an idea. An hour later one is stuck waiting for permission, one finished twenty minutes ago, and you can't remember which terminal holds which. Initiative Workbench puts every agent in one window, sorted by the work it belongs to, with a single inbox for everything that needs you.

![Initiative Workbench: initiatives and their agents on the left, the inbox below, the selected conversation on the right](docs/images/workbench.png)

## What you get

**One inbox for everything waiting on you.** Permission requests, questions, errors and finished work land as cards in a single queue. Allow, deny, answer or snooze without hunting for the right terminal. Keyboard-driven: `j`/`k` to move, `y`/`n` to allow or deny, `1`–`9` to pick an answer, `e` to mark done.

**Agents organized by what they're for.** Group sessions into initiatives, the directions you're exploring (and the ones you dropped), features, and the branches that ship them. Every node rolls up the status of what's under it, so you can see at a glance where things stand. A feature's status follows its pull requests on GitHub.

**Answers, not walls of output.** Each turn shows your prompt, a folded "worked for 2 minutes · 14 tool calls" row, and the final answer on its own card. The working-out is one click away when you want it.

**Branch a conversation.** Fork any session to try something else or ask a side question, without disturbing the original. Throwaway branches stay out of the way; keep the ones that matter.

**"Research this" before you decide.** Not sure whether to allow `rm -rf build/`? One click starts a side session that looks into it and puts its answer on the inbox card. Nothing reaches your agent until you say so.

**Talk instead of type.** Dictate prompts with on-device speech recognition (whisper.cpp), with your project's vocabulary spelled right. You always see the text before it's sent.

**Catch ideas without breaking focus.** Press `n`, say or type the thought, and get back to work. Ideas wait in a list until you pick one up and turn it into an agent.

**One-click prompts.** Wrap up, Review, Add tests, Open PR: your own templates as buttons above the composer. They fill the box; you still send.

**Shells next to agents.** A tree node can be a terminal in that feature's folder, so the manual work sits beside the agent work.

**Clean up after yourself.** Closing a workspace removes only the worktrees the app created, refuses to delete uncommitted or unpushed work unless you insist, and archives its sessions.

## Your machine, your subscription

- **Runs on your computer.** A small Node server with a web UI. Your code, sessions and history stay in a local SQLite database.
- **Uses your Claude subscription.** Real Claude Code sessions through the Claude Agent SDK, with your existing settings, CLAUDE.md files, MCP servers and permission rules. Nothing is auto-approved behind your back.
- **Survives restarts.** Close the tab, restart the server: every session and its history is still there.
- **Reach it from anywhere you trust.** Add a token and open it from your laptop or phone over Tailscale or an SSH tunnel. Run it on several machines and jump between them from the Servers list.
- **Stays running.** One script installs it as a login service on Linux, WSL2 and macOS. An optional desktop window (Tauri) is available too.

## Try it in two minutes

Needs Node 22.18+ (24 LTS recommended) and pnpm 10.

```sh
pnpm install && pnpm build && pnpm start   # http://127.0.0.1:4317
```

If you already use Claude Code on this machine, that's it: the workbench uses the same login. Otherwise press **Sign in to Claude** in the app. To look around first without spending anything, set `"engine": "fake"` in `~/.config/initiative-workbench/config.json` and you get a scripted agent that echoes back what you say.

[docs/running.md](docs/running.md) covers signing in, voice input, remote access, the background service and the desktop window.

## Status

A personal project under active development. The core loop (sessions, the inbox, organization, branching, voice, templates, remote access) works and is covered by unit tests and end-to-end browser tests. The desktop window is tested on Linux only so far.

## For contributors

```sh
pnpm verify   # typecheck, lint, unit tests, build, and end-to-end browser tests
```

[docs/PLAN.md](docs/PLAN.md) has the design, [docs/DECISIONS.md](docs/DECISIONS.md) the reasons behind it, and [CLAUDE.md](CLAUDE.md) the rules for agents working on the code.
