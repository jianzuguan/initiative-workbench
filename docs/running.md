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

Open http://127.0.0.1:4317, press **New**, type a message and press Ctrl+Enter. Milestone 1 uses a fake engine that echoes your message (with a pretend tool call), so it costs nothing. Close the tab, reopen it: the session and its history are still there. Restart the server: same.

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
{ "host": "127.0.0.1", "port": 4317, "authMode": "oauth", "engine": "fake" }
```

The server refuses to start if `ANTHROPIC_API_KEY` is set while `authMode` is `oauth`, because the key would silently override your subscription token.

## Background service (Linux / WSL2)

```sh
scripts/install-service.sh
```

This installs a systemd **user** unit using the Node binary on your PATH, starts it, and enables lingering so it keeps running without a login session.

### WSL2 specifics

1. systemd must be on. In the distro, `/etc/wsl.conf` needs:

   ```ini
   [boot]
   systemd=true
   ```

   then from Windows: `wsl --shutdown`, and open the distro again.
2. Keep repos in the Linux filesystem (`~/…`), not `/mnt/c`.
3. The UI runs in a Windows browser at http://localhost:4317 (WSL2 forwards localhost).
4. The distro only runs when something starts it. A Windows login task that runs `wsl.exe -d <distro> --exec true` keeps it up; a script for that comes in milestone 7.

macOS (launchd) is milestone 7.
