#!/usr/bin/env bash
# Builds the macOS app (the desktop window: front end only) on this Mac and puts it in ~/Applications.
# The app holds no server: it opens the server that runs on its own (the login service, or
# `pnpm workbench start`). scripts/install-service.sh runs this on macOS; run it alone to rebuild the app.
# Building needs Rust (https://rustup.rs). Without it, this says how to get it and installs nothing.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
apps="${IW_APPS_DIR:-$HOME/Applications}"
name="Initiative Workbench.app"

if ! command -v cargo >/dev/null 2>&1; then
  echo "The macOS app was not installed: building it needs Rust. Install it, then run scripts/install-mac-app.sh:"
  echo "  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  exit 0
fi

echo "Building the macOS app (a few minutes the first time)…"
(cd "$repo" && pnpm build:desktop --here --bundles app)
# Tauri builds into Cargo's target folder, which CARGO_TARGET_DIR can move.
built="${CARGO_TARGET_DIR:-$repo/desktop/target}/release/bundle/macos/$name"
if [[ ! -d "$built" ]]; then
  echo "The build finished but $built is missing." >&2
  exit 1
fi
mkdir -p "$apps"
rm -rf "${apps:?}/$name"
cp -R "$built" "$apps/$name"
# The app starts and shuts down the server with the command in desktop.json, which this writes.
node "$repo/packages/server/src/background-cli.ts" start || echo "The server did not start; the app will try again."
echo "Installed $apps/$name. Open it from Spotlight or Launchpad; it shows the server running at login."
