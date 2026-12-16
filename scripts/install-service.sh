#!/usr/bin/env bash
# Installs the server as a background service that starts at login, and starts it:
#   Linux and WSL2: a systemd user service.   macOS: a launchd LaunchAgent.
# `--print` writes the service file to stdout instead of installing it.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
node="$(command -v node)"
print=false
[[ "${1:-}" == "--print" ]] && print=true
platform="${IW_PLATFORM:-$(uname -s)}"

# Escapes a value for a sed replacement (and, for the plist, for XML).
sed_value() { printf '%s' "$1" | sed -e 's/[\\#&]/\\&/g'; }
xml_value() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }

if [[ "$platform" == "Darwin" ]]; then
  label="com.initiative-workbench.server"
  log="$HOME/Library/Logs/initiative-workbench.log"
  render() {
    sed -e "s#@NODE@#$(sed_value "$(xml_value "$node")")#g" \
      -e "s#@REPO@#$(sed_value "$(xml_value "$repo")")#g" \
      -e "s#@PATH@#$(sed_value "$(xml_value "$PATH")")#g" \
      -e "s#@LOG@#$(sed_value "$(xml_value "$log")")#g" \
      "$repo/service/launchd/$label.plist"
  }
  if $print; then render; exit 0; fi
  agents="$HOME/Library/LaunchAgents"
  mkdir -p "$agents" "$(dirname "$log")"
  render > "$agents/$label.plist"
  domain="gui/$(id -u)"
  # Replace a running copy, then load and start the new one.
  launchctl bootout "$domain/$label" 2>/dev/null || true
  launchctl bootstrap "$domain" "$agents/$label.plist"
  launchctl kickstart -k "$domain/$label"
  echo "Installed. Status: launchctl print $domain/$label"
  echo "Logs:   tail -f $log"
  echo "Remove: launchctl bootout $domain/$label && rm $agents/$label.plist"
else
  render() {
    sed -e "s#@NODE@#$(sed_value "$node")#g" -e "s#@REPO@#$(sed_value "$repo")#g" \
      "$repo/service/systemd/initiative-workbench.service"
  }
  if $print; then render; exit 0; fi
  unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  mkdir -p "$unit_dir"
  render > "$unit_dir/initiative-workbench.service"
  systemctl --user daemon-reload
  systemctl --user enable --now initiative-workbench.service
  # Keep user services running after logout (and before login, once the distro is up).
  loginctl enable-linger "$USER" || echo "Could not enable linger; run: sudo loginctl enable-linger $USER"
  echo "Installed. Status: systemctl --user status initiative-workbench"
  echo "Logs:   journalctl --user -u initiative-workbench -f"
fi
echo "Node:   $node (re-run this script if you change Node versions)"
