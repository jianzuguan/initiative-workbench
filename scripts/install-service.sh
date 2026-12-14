#!/usr/bin/env bash
# Installs the server as a systemd user service (Linux and WSL2) and starts it.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
node="$(command -v node)"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$unit_dir"
sed -e "s#@NODE@#$node#g" -e "s#@REPO@#$repo#g" "$repo/service/systemd/initiative-workbench.service" \
  > "$unit_dir/initiative-workbench.service"
systemctl --user daemon-reload
systemctl --user enable --now initiative-workbench.service
# Keep user services running after logout (and before login, once the distro is up).
loginctl enable-linger "$USER" || echo "Could not enable linger; run: sudo loginctl enable-linger $USER"
echo "Installed. Status: systemctl --user status initiative-workbench"
echo "Logs:   journalctl --user -u initiative-workbench -f"
echo "Node:   $node (re-run this script if you change Node versions)"
