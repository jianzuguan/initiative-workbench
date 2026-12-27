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

`pnpm start` runs the server in that terminal, so closing the terminal stops it and every running session. To keep it running on its own, start it in the background instead (next section).

## Keep it running when you close the app

The app is two parts: the **server** (it runs the Claude sessions and terminals, and keeps everything in its database) and the **window** (a browser tab or the desktop window), which only shows it. Closing the window never stops a session. The server stops only when its own process does.

```sh
pnpm workbench start     # starts it in the background and returns; it outlives this terminal
pnpm workbench status
pnpm workbench stop      # stops it: running turns and terminal shells end; a chat carries on from your next message
pnpm workbench restart   # after pulling new code
```

It runs as you, natively, so sessions can reach every folder you can. Its output goes to `~/.local/state/initiative-workbench/server.log`. `stop` asks the server for its process id and stops exactly that process, whichever way it was started. On a Mac with the [login service](#background-service), `stop` also takes the service out of launchd until the next `start` or login, so launchd can't bring the server back, and `start` has launchd run the server.

The first `pnpm workbench start` also writes the command to `desktop.json` (unless that file already names a start command or another machine's server), so from then on the [desktop window](#desktop-window) starts the server itself when it finds none, the way Orca's app starts its background daemon. Quitting the window leaves it running.

What ends sessions: `pnpm workbench stop`, killing the server's process, or the machine shutting down or restarting. To have it back after a restart without opening anything, install it as a login service ([Background service](#background-service)); the service and `pnpm workbench` work together, since both find the server by asking its address.

Why not Docker: a container sees only the folders mounted into it, and agents need to reach any repo or folder on the machine when asked. The server runs directly on the machine instead.

## Connect your Claude subscription

The default engine (`claude-sdk`) runs real Claude Code sessions through the Claude Agent SDK, billed to your Claude subscription. The server starts without signing in: the tree, workspaces and terminals all work, and only Claude sessions need it.

- **Already use Claude Code on this machine?** Nothing to do. The workbench uses the same login (`~/.claude`), the way `claude` in a terminal does.
- **Otherwise**, press **Sign in to Claude** in the strip under the top bar. The server runs Claude Code's own `claude auth login`; on the server's own machine a browser tab opens and the sign-in finishes by itself. From another machine, open the link in the strip, sign in, and paste the code claude.ai shows into the strip. Claude Code keeps the login and refreshes it; the workbench never sees it.
- Signing in with `claude auth login` (or `/login` inside `claude`) in any terminal, including a workbench terminal, works too.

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
| Logs (`server.log`)          | `~/.local/state/initiative-workbench/` |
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

`desktop/` wraps the workbench in its own window (Tauri). The window shows "Connecting…" until the server answers, then loads the server's own page. If no server answers and `desktop.json` has a `start` command (the first `pnpm workbench start` writes it), the window runs it, which starts the server in the background and detached from the window: closing the window leaves the server and its sessions running, and the next window finds them. Without a `start` command it waits for a server you start yourself or a login service (below). It opens this machine's server, at the host and port in `config.json`; to open another machine's, put `{ "server": "http://laptop.tail1234.ts.net:4317" }` in `~/.config/initiative-workbench/desktop.json`. Links to other sites (a PR, a link in an answer) open in your browser, since the window has no back button.

### Install the macOS app

On a Mac, `scripts/install-service.sh` (the [background service](#background-service) install) also builds the app and puts **Initiative Workbench** in `~/Applications`, so it is in Spotlight and Launchpad. The app is only the front end, the window: the server stays exactly as it was, run by the login service the same script installs, and the app opens it. Quitting the app leaves the server running; only the status bar icon's **Shut Down Server** and **Quit and Shut Down Server** stop it.

### The status bar icon (macOS)

While the app runs, its icon is in the macOS status bar. It is solid when the server runs and an outline when it doesn't, and is checked every 3 seconds. Its menu has:

- **The server's status**, such as "Server is running: 2 chats working, 1 terminal open".
- **Open Initiative Workbench**: brings the window back. Closing the window keeps the app in the status bar.
- **Shut Down Server…** / **Start Server**: asks first if chats are working or terminals are open, since shutting down ends those turns and closes the terminals. Chats carry on from your next message.
- **Quit and Shut Down Server…**: shuts the server down, then quits the app. If the server doesn't stop, the app stays open and says why.
- **Quit, Keep Server Running**: the same as Cmd+Q.

A server that is shut down stays down until you start it: with the icon, by opening the app's window again, with `pnpm workbench start`, or at your next login if the login service is installed. The start and shut down items need the `start` command in `desktop.json`, which `scripts/install-mac-app.sh` and `pnpm workbench start` write; without it, or when the app opens another machine's server, the icon only shows the status.

It is built on your Mac with `pnpm build:desktop --here --bundles app`, so it needs Rust (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh`); without Rust the script installs the service, says how to get Rust, and skips the app. An app built on your own Mac isn't quarantined, so it opens without the unsigned-app warning. To rebuild just the app after pulling new code: `scripts/install-mac-app.sh`.

### Build the app for macOS and Windows

```sh
pnpm build:desktop
```

One command builds the macOS app (`.dmg`, one app for Apple silicon and Intel) and the Windows app (`.msi` and a setup `.exe`) and puts them in `desktop/bundles/`. Tauri builds only for the system it runs on, so the command runs the `desktop-build` workflow on GitHub's macOS and Windows machines, at the commit your branch has on GitHub (push first; it refuses otherwise), waits for it, and downloads the result. It needs `gh`, signed in (`gh auth login`). Every PR that changes `desktop/` runs the same build.

`pnpm build:desktop --here` builds for this machine only, with no GitHub (`.deb`/`.AppImage` on Linux too; needs Rust, and on Linux `sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev`). Extra options go to `tauri build`, e.g. `pnpm build:desktop --here --bundles deb`. For a window with hot reload: `cd desktop && pnpm exec tauri dev`.

Both Windows installers ask where to install: the setup `.exe` (NSIS) and the `.msi` each have a **Choose install location** page, with a per-user folder (no admin rights) as the default. The setup `.exe` is the one to use; the `.msi` is there for tools that want one. The installers are not signed. On macOS, the first time, right-click the app and choose **Open** (or `xattr -dr com.apple.quarantine "/Applications/Initiative Workbench.app"`). On Windows, SmartScreen asks once: **More info**, then **Run anyway**.

### Windows: the server runs in WSL2

The Windows app is only the window; the server runs inside WSL2, where your repos and tools are. Set it up once, in the distro:

```sh
cd ~/initiative-workbench    # your checkout, in the Linux filesystem
pnpm install && pnpm build
pnpm workbench start
```

Run in WSL, `pnpm workbench start` also writes `desktop.json` in your Windows user folder (`%USERPROFILE%\.config\initiative-workbench\`) with the server's address and how to start it through `wsl.exe` (it finds that folder with `cmd.exe` and `wslpath`, so WSL interop must be on, as it is by default). From then on, opening the Windows app starts the server in WSL when none answers, and shows it once it does. WSL2 forwards `127.0.0.1` from Windows to the distro.

WSL stops a distro soon after its last Windows-side process ends, which would stop the server. So the `wsl.exe` the app starts stays running after the server is up, as a hidden keep-alive (`sleep infinity` under `flock`, so there is only ever one); it outlives the window, so closing the app leaves the server and its sessions running until you sign out of Windows or run `pnpm workbench stop`. To also have the server up at Windows logon without opening the app, use the login service and task under [WSL2 specifics](#wsl2-specifics).

The command remembers the PATH (and any `XDG_*` folders) of the shell you ran it in, because `wsl.exe` starts programs with a bare environment; run it again from a fresh shell after you change Node versions or move the checkout (delete the Windows `desktop.json` first, since it is only written when it names no server or start command). To open a different machine's server from Windows, put `{ "server": "http://laptop:4317" }` there instead.

Tested: the Linux window, the build of both installers on GitHub's runners, and the WSL start command's script. Not yet tried by hand: opening the macOS and Windows apps, the macOS status bar icon (its menu was driven in a Linux build), the WSL start from a real Windows machine, and the microphone (voice input) inside the window, which depends on the system web view's permissions.

## Terminals

A terminal opens in the folder chosen in Settings (your home folder by default) and runs your `$SHELL` with the server's environment. Its recent output (256 KB) is kept in memory only, so a page reload redraws the screen but a server restart doesn't.

Run `claude` in it and, from your first message on, the **Chat** switch in its title bar turns the terminal into a chat on that conversation. The switch back opens a terminal and runs `claude --resume` for you. In bash, zsh and fish this works by itself: the workbench's startup files (`~/.local/state/initiative-workbench/shell`) load your own first, then define a `claude` function that adds two hooks reporting the session id. Your files aren't changed. A `claude` function of your own is left alone, and then (or in another shell) the terminal stays a plain one. It runs the `claude` on your PATH, or the copy that comes with the workbench if you have none.

## Database updates

When a new version changes the database, the server first copies it to `workbench.db.before-<change>` beside it (`~/.local/share/initiative-workbench/`). To go back, stop the server, check out the older version, delete `workbench.db`, `workbench.db-wal` and `workbench.db-shm`, and rename the copy to `workbench.db`. What was added since is lost. Delete the copies when you no longer want them.

## Background service

```sh
scripts/install-service.sh
```

It installs the server so it starts at login and restarts if it crashes, using the Node binary on your PATH, and starts it now. Re-run it after changing Node versions or moving the checkout. `scripts/install-service.sh --print` shows the file it would install without installing anything.

- **Linux and WSL2:** a systemd **user** unit, with lingering on so it keeps running without a login session. Status: `systemctl --user status initiative-workbench`; logs: `journalctl --user -u initiative-workbench -f`.
- **macOS:** a launchd agent, `~/Library/LaunchAgents/com.initiative-workbench.server.plist`. launchd starts programs with a bare PATH, so the agent keeps the PATH (and any `XDG_*` folders) you had when you ran the script (sessions need `git`, `gh`, `claude` and `whisper-cli` from it): re-run it if you install those somewhere new. Status: `launchctl print gui/$(id -u)/com.initiative-workbench.server`; logs: `~/Library/Logs/initiative-workbench.log`. It then builds the macOS app on your Mac and puts it in `~/Applications` (see [Install the macOS app](#install-the-macos-app)); `IW_NO_APP=1 scripts/install-service.sh` skips that.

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
