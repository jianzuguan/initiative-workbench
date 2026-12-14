#!/usr/bin/env bash
# Prints a markdown table of lines added/removed per category for the current branch.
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
  if (path ~ /\.(ts|tsx|css|html|sh)$/) return "Production code"
  return "Other"
}
{
  c = category($3)
  add = ($1 == "-") ? 0 : $1; del = ($2 == "-") ? 0 : $2
  files[c]++; plus[c] += add; minus[c] += del
  tf++; tp += add; tm += del
}
END {
  n = split("Production code|Tests|Documentation|Agent instructions (skills, CLAUDE.md)|Config, build and CI|Generated (lockfile, migrations)|Other", order, "|")
  print "| Category | Files | Added | Removed |"
  print "|---|---:|---:|---:|"
  for (i = 1; i <= n; i++) { c = order[i]; if (files[c]) printf "| %s | %d | +%d | -%d |\n", c, files[c], plus[c], minus[c] }
  printf "| **Total** | **%d** | **+%d** | **-%d** |\n", tf, tp, tm
}'
