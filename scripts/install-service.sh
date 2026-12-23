#!/usr/bin/env bash
# Installs the server as a background service that starts at login, and starts it:
#   Linux and WSL2: a systemd user service.   macOS: a launchd LaunchAgent, plus the macOS app
#   (the window, front end only) in ~/Applications, built here by scripts/install-mac-app.sh.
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
  # XDG folders you have set decide where the app keeps its data, so the agent keeps them too.
  xdg=""
  for name in XDG_CONFIG_HOME XDG_DATA_HOME XDG_STATE_HOME XDG_CACHE_HOME; do
    if [[ -n "${!name:-}" ]]; then
      xdg+="    <key>$name</key>"$'\n'"    <string>$(xml_value "${!name}")</string>"$'\n'
    fi
  done
  render() {
    sed -e "s#@NODE@#$(sed_value "$(xml_value "$node")")#g" \
      -e "s#@REPO@#$(sed_value "$(xml_value "$repo")")#g" \
      -e "s#@PATH@#$(sed_value "$(xml_value "$PATH")")#g" \
      -e "s#@LOG@#$(sed_value "$(xml_value "$log")")#g" \
      "$repo/service/launchd/$label.plist" |
      while IFS= read -r line; do
        if [[ "$line" == "@XDG@" ]]; then printf '%s' "$xdg"; else printf '%s\n' "$line"; fi
      done
  }
  if $print; then render; exit 0; fi
  agents="$HOME/Library/LaunchAgents"
  mkdir -p "$agents" "$(dirname "$log")"
  render > "$agents/$label.plist"
  domain="gui/$(id -u)"
  # Replace a running copy, then load and start the new one.
  if launchctl bootout "$domain/$label" 2>/dev/null; then
    # bootout returns before launchd has finished; bootstrapping too soon fails with error 5.
    for _ in $(seq 1 50); do
      launchctl print "$domain/$label" >/dev/null 2>&1 || break
      sleep 0.2
    done
  fi
  launchctl bootstrap "$domain" "$agents/$label.plist"
  launchctl kickstart -k "$domain/$label"
  echo "Installed. Status: launchctl print $domain/$label"
  echo "Logs:   tail -f $log"
  echo "Remove: launchctl bootout $domain/$label && rm $agents/$label.plist"
  # The window to go with it: the macOS app, built here and put in ~/Applications (IW_NO_APP=1 skips it).
  if [[ "${IW_NO_APP:-}" != "1" ]]; then
    "$repo/scripts/install-mac-app.sh"
  fi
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
