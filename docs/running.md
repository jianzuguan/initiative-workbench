# Running Initiative Workbench

## Requirements

- Node 22.18 or newer (24 LTS recommended; see `.nvmrc`). The server runs TypeScript directly, no build step.
- pnpm 10 (`corepack enable` picks the version from `package.json`).

## Try it

```sh
pnpm install
pnpm build          # builds the UI into packages/ui/dist
pnpm start          # http://127.0.0.1:4317
```

Open http://127.0.0.1:4317, press **New**, type a message and press Ctrl+Enter. Close the tab, reopen it: the session and its history are still there. Restart the server: same.

## Docker Compose

Instead of installing Node and pnpm, you can run the server in a container. It needs no token to start and uses your existing Claude Code login, as `pnpm start` does.

First time, from the checkout:

```sh
# Folders the container mounts. Docker would create missing ones as root, and a missing
# ~/.gitconfig as a folder, so make them yourself.
mkdir -p ~/.claude ~/.config/initiative-workbench ~/.local/share/initiative-workbench \
  ~/.local/state/initiative-workbench ~/.config/gh ~/code
touch ~/.gitconfig
# Run as you, so files it writes in those folders are yours.
printf 'IW_UID=%s\nIW_GID=%s\n' "$(id -u)" "$(id -g)" > .env
docker compose up -d --build
```

Open http://127.0.0.1:4317. `docker compose logs -f` shows the log, `docker compose down` stops it, and `docker compose up -d --build` after a `git pull` updates it. It restarts with Docker unless you stop it.

What it mounts, each at the same path as on your machine (inside, `HOME` is your own), so folder paths, worktrees and Claude's per-project history match a native install:

- `~/.claude`: your Claude Code login and settings. Already signed in with `claude` on Linux? Nothing to do. On macOS, Claude Code keeps the login in the Keychain, which the container can't read, so press **Sign in to Claude** in the strip once (use the code-paste route) and the login is saved in `~/.claude`.
- `~/.config`, `~/.local/share` and `~/.local/state` `/initiative-workbench`: the same config, `env` file, database and worktrees as `pnpm start`. Don't run both at once against the same data.
- `~/code`: your repos. Sessions and terminal nodes can only open folders under it. Put `IW_PROJECTS=/path/to/repos` in `.env` to mount another folder.
- `~/.gitconfig` (read-only) and `~/.config/gh`: your git name and email, and the `gh` login for PR status. On macOS `gh` also keeps its login in the Keychain: run `gh auth login` once in a workbench terminal.

The image has `git`, `gh`, `ssh` and `bash`, but not whisper.cpp (voice input) or your own tools. For SSH git remotes, or any other folder, add a `compose.override.yaml` beside `compose.yaml`, for example:

```yaml
services:
  workbench:
    volumes:
      - ${HOME}/.ssh:${HOME}/.ssh:ro
```

The port is published on 127.0.0.1 only. `IW_PORT=5000` in `.env` moves it; leave `port` in `config.json` at 4317, since that is the port inside the container. To reach it from other machines, set `IW_SERVER_TOKEN` first (Remote access, below), then change `127.0.0.1` in `compose.yaml`: inside the container the server listens on every interface and relies on that line.

`pnpm e2e:docker` checks all this against a fresh home (it needs Docker and a built image: `docker compose build` first); CI runs it as the `e2e (docker-compose)` job.

## Connect your Claude subscription

The default engine (`claude-sdk`) runs real Claude Code sessions through the Claude Agent SDK, billed to your Claude subscription. The server starts without signing in: the tree, workspaces and terminals all work, and only Claude sessions need it.

- **Already use Claude Code on this machine?** Nothing to do. The workbench uses the same login (`~/.claude`), the way `claude` in a terminal does.
- **Otherwise**, press **Sign in to Claude** in the strip under the top bar. The server runs Claude Code's own `claude auth login`; on the server's own machine a browser tab opens and the sign-in finishes by itself. From another machine, open the link in the strip, sign in, and paste the code claude.ai shows into the strip. Claude Code keeps the login and refreshes it; the workbench never sees it.
- Signing in with `claude auth login` (or `/login` inside `claude`) in any terminal, including a workbench terminal node, works too.

You don't need to install Claude Code separately: the Agent SDK brings its own copy, and the workbench runs that one.

`CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`) still works if you set it in `~/.config/initiative-workbench/env`, for headless machines where you'd rather not sign in interactively. It wins over the stored login. The server reads that `env` file on start (`pnpm start` and the systemd service alike); a variable already set in your shell wins over the file.

The server refuses to start if `ANTHROPIC_API_KEY` is set while `authMode` is `oauth`, because the key would silently override your subscription, and it strips that key from the agents' environment. To pay per token instead, set `"authMode": "api-key"` and put `ANTHROPIC_API_KEY` in the `env` file; until it's set, the strip says so.

## PR status

A feature's status follows the PRs of its work items (branches). The server checks them every `prPollMinutes` (default 5, `0` turns it off) with the GitHub CLI, run in the repo's folder: install `gh` and sign in once with `gh auth login`. Without it, work items simply show no PR state and the server logs why.

## Choosing the engine

`"engine"` in `config.json`:

- `"claude-sdk"` (default): real Claude Code sessions. Each session's agents see your user, project and local Claude settings (`~/.claude`, `.claude/` in the repo), including CLAUDE.md, MCP servers and permission rules. Tool permissions the rules don't settle, and AskUserQuestion, wait for your answer in the app; nothing is auto-approved.
- `"fake"`: a scripted engine that echoes your message with a pretend tool call. Costs nothing and needs no sign-in; good for UI work. Tests and the e2e specs always use it.

The design system catalogue (every colour and component) is at http://127.0.0.1:4317/design-system.html.

For UI development with hot reload: `pnpm dev` (server with `--watch`, Vite on http://localhost:5173 proxying to the server).

## Where data lives (XDG)

| What                         | Default                                |
| ---------------------------- | -------------------------------------- |
| Config: `config.json`, `env` | `~/.config/initiative-workbench/`      |
| Database, initiative folders | `~/.local/share/initiative-workbench/` |
| Logs (later)                 | `~/.local/state/initiative-workbench/` |
| Cache                        | `~/.cache/initiative-workbench/`       |

`config.json` (all optional):

```json
{ "host": "127.0.0.1", "port": 4317, "authMode": "oauth", "engine": "claude-sdk", "prPollMinutes": 5 }
```

Secrets go in `env` (KEY=value lines), never in `config.json`.

`host` must be a loopback address (127.0.0.1, localhost or ::1): the server runs Claude sessions and terminal shells, so it refuses to start on an address other machines could reach until it supports a bearer token.

## Voice input

The microphone button in the composer and the Ideas pop-up records in the browser, transcribes on this machine with [whisper.cpp](https://github.com/ggml-org/whisper.cpp), and shows two versions: **Tidied** (fillers like "um" removed, your vocabulary's spelling, sentences capitalised) and **As heard**. Pick one and press **Use this**: it only fills the box, you still read it and send or save it yourself.

1. Install whisper.cpp so `whisper-cli` is on your `PATH` (Homebrew: `brew install whisper-cpp`; or build it from source, which puts it in `build/bin/`).
2. Download a model, for example `ggml-base.en.bin` (`sh ./models/download-ggml-model.sh base.en` in the whisper.cpp checkout), and put it at `~/.local/share/initiative-workbench/whisper/ggml-base.en.bin`.
3. Optional, in `config.json`:
   ```json
   { "voice": { "whisperBinary": "/path/to/whisper-cli", "model": "/path/to/ggml-small.en.bin", "language": "en" } }
   ```

**Polish with Claude** adds a third version on request: Claude (the `haiku` model by default; set `voice.polishModel` to change it) fixes grammar, false starts and misheard words without changing what you meant. Each press uses a little of your Claude subscription, so it never runs on its own.

If `whisper-cli` is missing, the button says so instead of failing silently. **Vocabulary** in the top bar holds the names and jargon you use: they are passed to whisper as a hint and their spelling is enforced in the tidied version. Audio is written to a temporary file in `~/.cache/initiative-workbench/voice/` and deleted straight after transcribing. With the fake engine, transcription returns a fixed sentence so tests need no microphone or model.

## Remote access

By default the server listens on 127.0.0.1 and only this machine can use it. To reach it from your phone or another computer, give it a token first:

```sh
echo "IW_SERVER_TOKEN=$(openssl rand -hex 32)" >> ~/.config/initiative-workbench/env
```

Then set `"host"` in `config.json` to the address other machines should use (for example your Tailscale IP, or `0.0.0.0`) and restart. The server refuses a non-loopback host without a token, and a token shorter than 32 letters, digits, `-` or `_`.

With a token set, every API request and the WebSocket must carry it, from this machine too. The first time you open the app in a browser it asks for the token and keeps it in that browser (per server address); the sign-out button in the top bar forgets it. Scripts send `Authorization: Bearer <token>`. Sessions and terminal shells don't get the token in their environment, but they run as you and could read it from the env file: the token keeps other machines out, not your own agents.

The server speaks plain HTTP, so the token is only as private as the network. Use it over Tailscale (or another WireGuard VPN) or an SSH tunnel (`ssh -L 4317:127.0.0.1:4317 <host>`, which needs no token at all), never across the open internet.

### Switching between servers

If you run the workbench on more than one machine, add the others under **Servers** in the top bar (a name and an address such as `laptop.tail1234.ts.net:4317`). **Open** loads that server's own page, which has its own sign-in. The list is kept in this browser, per server address, so add the others on each server you open from.

## Desktop window

`desktop/` wraps the workbench in its own window (Tauri). It does not start the server: run the server as a login service (below), and the window shows "Connecting…" until the server answers, then loads the server's own page. It opens this machine's server, at the host and port in `config.json`; to open another machine's, put `{ "server": "http://laptop.tail1234.ts.net:4317" }` in `~/.config/initiative-workbench/desktop.json`. Links to other sites (a PR, a link in an answer) open in your browser, since the window has no back button.

On Windows the server runs in WSL2, and its `config.json` is inside the distro, where the window can't read it. WSL forwards localhost, so the default `127.0.0.1:4317` works; if you changed the port, name the server in `desktop.json` under `%USERPROFILE%\.config\initiative-workbench\`.

```sh
# Linux needs WebKitGTK: sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev
cargo install tauri-cli --version '^2' --locked
cd desktop
cargo tauri dev            # run it
cargo tauri build          # an app bundle (.app/.dmg, .deb/.AppImage, .msi) under target/release/bundle
```

Tested on Linux (WebKitGTK). Not yet tried: macOS and Windows builds, and the microphone (voice input) inside the window, which depends on the system web view's permissions.

## Terminal nodes

The terminal button (in the tree header, or on an initiative, group or feature) opens a shell in that place's folder. It runs your `$SHELL` with the server's environment. Its recent output (256 KB) is kept in memory only, so a page reload redraws the screen but a server restart doesn't.

## Background service

```sh
scripts/install-service.sh
```

It installs the server so it starts at login and restarts if it crashes, using the Node binary on your PATH, and starts it now. Re-run it after changing Node versions or moving the checkout. `scripts/install-service.sh --print` shows the file it would install without installing anything.

- **Linux and WSL2:** a systemd **user** unit, with lingering on so it keeps running without a login session. Status: `systemctl --user status initiative-workbench`; logs: `journalctl --user -u initiative-workbench -f`.
- **macOS:** a launchd agent, `~/Library/LaunchAgents/com.initiative-workbench.server.plist`. launchd starts programs with a bare PATH, so the agent keeps the PATH (and any `XDG_*` folders) you had when you ran the script (sessions need `git`, `gh`, `claude` and `whisper-cli` from it): re-run it if you install those somewhere new. Status: `launchctl print gui/$(id -u)/com.initiative-workbench.server`; logs: `~/Library/Logs/initiative-workbench.log`.

### WSL2 specifics

1. systemd must be on. In the distro, `/etc/wsl.conf` needs:

   ```ini
   [boot]
   systemd=true
   ```

   then from Windows: `wsl --shutdown`, and open the distro again.
2. Keep repos in the Linux filesystem (`~/…`), not `/mnt/c`.
3. The UI runs in a Windows browser at http://localhost:4317 (WSL2 forwards localhost).
4. WSL stops a distro shortly after its last Windows-side process ends, which stops the server too. To keep it up while you're logged in to Windows, run this once in PowerShell from the checkout (use your distro's name from `wsl --list`):

   ```powershell
   powershell -ExecutionPolicy Bypass -File \\wsl$\Ubuntu\home\<you>\initiative-workbench\service\windows\install-wsl-login-task.ps1 -Distro Ubuntu
   ```

   It adds a Task Scheduler task that starts a hidden `sleep infinity` in the distro at each logon, so the distro (and the systemd service in it) stays running.
