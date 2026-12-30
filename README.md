# Initiative Workbench

**Run a dozen Claude Code agents without losing track of any of them.**

You start one agent on a bug, another on a refactor, a third researching an idea. An hour later one is stuck waiting for permission, one finished twenty minutes ago, and you can't remember which terminal holds which. Initiative Workbench puts every agent in one window, in a tree sorted by the work it belongs to, with a single inbox for everything that needs you.

![Initiative Workbench: the tree of work and its chats on the left, the inbox below, the selected chat on the right](docs/images/workbench.png)

## What you get

**One inbox for everything waiting on you.** Permission requests, questions, errors and finished work land as cards in a single queue. Allow, deny, answer or snooze without hunting for the right terminal. Keyboard-driven: `j`/`k` to move, `y`/`n` to allow or deny, `1`–`9` to pick an answer, `e` to mark done.

**Agents organized by what they're for.** Nest chats and terminals in a tree of plain, folder-like nodes: a project, a feature, an experiment, however you think about the work. A top-level node has its own working folder that everything inside it shares. Every node rolls up the status of what's under it, so you can see at a glance where things stand, and the git branches you track on a node show their pull request's state from GitHub.

**Answers, not walls of output.** Each turn shows your prompt, a folded "worked for 2 minutes · 14 tool calls" row, and the final answer on its own card. The working-out is one click away when you want it.

**Fork a conversation.** Fork any chat to try something else, without disturbing the original. For a quick side question, an aside is archived when you're done unless you keep it.

**"Research this" before you decide.** Not sure whether to allow `rm -rf build/`? One click starts a separate chat that looks into it and puts its answer on the inbox card. Nothing reaches your agent until you say so.

**Talk instead of type.** Dictate prompts with on-device speech recognition (whisper.cpp), with your project's vocabulary spelled right. You always see the text before it's sent.

**Catch ideas without breaking focus.** Press `n`, say or type the thought, and get back to work. Ideas wait in a list until you pick one up and turn it into an agent.

**One-click prompts.** Wrap up, Review, Add tests, Open PR: your own templates as buttons in the message box. They fill it in; you still send.

**Shells next to agents.** A terminal can sit anywhere in the tree, so the manual work sits beside the agent work. New terminals open in a folder you choose in Settings (your home folder by default).

**Drop into Claude Code whenever you like.** Turn any chat into a terminal with Claude Code open on the same conversation, slash commands included. Turn it back and the turns you typed there show up in the chat. Started `claude` in a terminal yourself? That can become a chat too.

**Know where each agent is working.** Under the message box, every chat shows its Claude session id, its folder and the git branch it's on.

**Light, dark, and your own colours.** Follow your computer's mode or pick one, and make a theme for each in Settings. Theme files made for Orca paste right in.

**Clean up after yourself.** Closing a workspace removes only the worktrees the app created, refuses to delete uncommitted or unpushed work unless you insist, and archives its chats.

**Add your own panels.** A plugin is a folder with one web page in it. Switch it on in Settings and it becomes a panel that can see your tree and inbox. [docs/plugins.md](docs/plugins.md) shows how, with an example to copy.

## Your machine, your subscription

- **Runs on your computer.** A small Node server with a web UI. Your code, chats and history stay in a local SQLite database.
- **Uses your Claude subscription.** Real Claude Code sessions through the Claude Agent SDK, with your existing settings, CLAUDE.md files, MCP servers and permission rules. Nothing is auto-approved behind your back.
- **Survives restarts.** Close the tab, restart the server: every chat and its history is still there.
- **Reach it from anywhere you trust.** Add a token and open it from your laptop or phone over Tailscale or an SSH tunnel. Run it on several machines and jump between them from the Servers list.
- **Agents keep working when you close the app.** `pnpm workbench start` runs the server in the background, so closing the window or the terminal never ends a chat. After that first start, the desktop window (Tauri) starts the server for you when it isn't running. To have it back after a reboot, one script installs it as a login service on Linux, WSL2 and macOS, and on a Mac also installs the app (the window) in ~/Applications.

## Try it in two minutes

Needs Node 22.18+ (24 LTS recommended) and pnpm 10.

```sh
pnpm install && pnpm build && pnpm start   # http://127.0.0.1:4317
pnpm workbench start                       # the same, in the background: sessions keep running after you close it
```

If you already use Claude Code on this machine, that's it: the workbench uses the same login. Otherwise press **Sign in to Claude** in the app. To look around first without spending anything, set `"engine": "fake"` in `~/.config/initiative-workbench/config.json` and you get a scripted agent that echoes back what you say.

[docs/running.md](docs/running.md) covers signing in, voice input, remote access, the background service and the desktop window.

## Status

A personal project under active development. The core loop (chats, the inbox, the tree, forks, voice, templates, remote access) works and is covered by unit tests and end-to-end browser tests. The desktop window is tested on Linux only so far.

## For contributors

```sh
pnpm verify   # typecheck, lint, unit tests, build, and end-to-end browser tests
```

[docs/PLAN.md](docs/PLAN.md) has the design, [docs/DECISIONS.md](docs/DECISIONS.md) the reasons behind it, [docs/GLOSSARY.md](docs/GLOSSARY.md) the words we use, and [CLAUDE.md](CLAUDE.md) the rules for agents working on the code.
