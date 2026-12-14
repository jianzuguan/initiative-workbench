#!/usr/bin/env bash
# Prints lines added/removed per category for the current branch, as a ```diff block so
# GitHub colours additions green and removals red. Paste it as-is into the PR body.
# Usage: scripts/pr-size.sh [base]   (default base: origin/main)
set -euo pipefail
base="${1:-origin/main}"

git diff --numstat "$(git merge-base "$base" HEAD)" HEAD | awk -F'\t' '
function category(path) {
  if (path ~ /(^|\/)pnpm-lock\.yaml$/ || path ~ /\/migrations\//) return "Generated (lockfile, migrations)"
  if (path ~ /(^|\/)test\// || path ~ /\.test\.tsx?$/ || path ~ /^scripts\/smoke/) return "Tests"
  if (path ~ /^\.claude\// || path ~ /(^|\/)CLAUDE\.md$/) return "Agent instructions (skills, CLAUDE.md)"
  if (path ~ /\.md$/) return "Documentation"
  if (path ~ /^\.github\// || path ~ /^service\// || path ~ /\.(json|ya?ml|toml)$/ || path ~ /(^|\/)tsconfig[^\/]*$/ || path ~ /^\./) return "Config, build and CI"
  # Runtime: code that runs inside the app (server, UI, shared contract).
  if (path ~ /^packages\/[^\/]+\/src\// || path ~ /^packages\/ui\/[^\/]+\.html$/) return "Runtime code"
  # Support: scripts and tool configs for dev, verification, CI/CD; never runs in the app.
  if (path ~ /^scripts\// || path ~ /\.config\.(ts|js|mjs)$/ || path ~ /\.(ts|tsx|js|mjs|sh)$/) return "Support code (scripts, tool config)"
  return "Other"
}
{
  c = category($3)
  add = ($1 == "-") ? 0 : $1; del = ($2 == "-") ? 0 : $2
  files[c]++; plus[c] += add; minus[c] += del
  tf++; tp += add; tm += del
}
function commas(n,   s) { s = sprintf("%d", n); while (s ~ /[0-9]{4}/) sub(/[0-9][0-9][0-9]($|,)/, ",&", s); return s }
END {
  n = split("Runtime code|Support code (scripts, tool config)|Tests|Documentation|Agent instructions (skills, CLAUDE.md)|Config, build and CI|Generated (lockfile, migrations)|Other", order, "|")
  print "```diff"
  printf "@@ %-40s %6s %9s @@\n", "Category", "Files", "Lines"
  for (i = 1; i <= n; i++) {
    c = order[i]; if (!files[c]) continue
    if (plus[c] || !minus[c]) printf "+ %-40s %6d %9s\n", c, files[c], "+" commas(plus[c])
    if (minus[c]) printf "- %-40s %6s %9s\n", c, plus[c] ? "" : files[c], "-" commas(minus[c])
  }
  printf "  %-40s %6d %9s %s\n", "Total", tf, "+" commas(tp), "-" commas(tm)
  print "```"
}'
