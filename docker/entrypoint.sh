#!/bin/sh
# Starts the server as your own user (IW_UID/IW_GID), so files it writes in the mounted folders
# (your Claude login, the database, worktrees in your repos) belong to you, not root.
set -eu

uid="${IW_UID:-1000}"
gid="${IW_GID:-1000}"
: "${HOME:?HOME must be set (compose passes your own)}"

# git and ssh want a name for the user.
getent group "$gid" >/dev/null || echo "workbench:x:$gid:" >>/etc/group
getent passwd "$uid" >/dev/null || echo "workbench:x:$uid:$gid::$HOME:/bin/bash" >>/etc/passwd

# Docker creates the parents of the mounted folders as root. Hand over the ones that are only
# in the container, so tools can write beside the mounts; a mounted folder is left as it is.
for dir in "$HOME" "$HOME/.config" "$HOME/.local" "$HOME/.local/share" "$HOME/.local/state" "$HOME/.cache"; do
  mkdir -p "$dir"
  mountpoint -q "$dir" || chown "$uid:$gid" "$dir"
done

cd /app
exec setpriv --reuid="$uid" --regid="$gid" --init-groups node packages/server/src/main.ts
