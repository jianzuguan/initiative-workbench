#!/usr/bin/env bash
# Prints a Markdown table of lines added/removed per category for the current branch.
# Added counts render green and removed counts red on GitHub (via its math rendering,
# the only way Markdown can colour text). Paste it as-is into the PR body.
# Usage: scripts/pr-size.sh [base]   (default base: origin/main)
set -euo pipefail
base="${1:-origin/main}"

git diff --numstat "$(git merge-base "$base" HEAD)" HEAD | awk -F'\t' '
function category(path) {
  if (path ~ /(^|\/)(pnpm-lock\.yaml|Cargo\.lock)$/ || path ~ /\/migrations\//) return "Generated (lockfile, migrations)"
  if (path ~ /(^|\/)test\// || path ~ /\.test\.tsx?$/ || path ~ /^scripts\/smoke/) return "Tests"
  if (path ~ /^\.claude\// || path ~ /(^|\/)CLAUDE\.md$/) return "Agent instructions (skills, CLAUDE.md)"
  if (path ~ /\.md$/) return "Documentation"
  if (path ~ /^\.github\// || path ~ /^service\// || path ~ /\.(json|ya?ml|toml)$/ || path ~ /(^|\/)tsconfig[^\/]*$/ || path ~ /^\./) return "Config, build and CI"
  # Runtime: code that runs inside the app (server, UI, shared contract, desktop window).
  if (path ~ /^packages\/[^\/]+\/src\// || path ~ /^packages\/ui\/[^\/]+\.html$/ || path ~ /^desktop\/(src|dist)\//) return "Runtime code"
  # Support: scripts and tool configs for dev, verification, CI/CD; never runs in the app.
  if (path ~ /^scripts\// || path ~ /\.config\.(ts|js|mjs)$/ || path ~ /\.(ts|tsx|js|mjs|sh|rs)$/) return "Support code (scripts, tool config)"
  return "Other"
}
{
  c = category($3)
  add = ($1 == "-") ? 0 : $1; del = ($2 == "-") ? 0 : $2
  files[c]++; plus[c] += add; minus[c] += del
  tf++; tp += add; tm += del
}
function commas(n,   s) { s = sprintf("%d", n); while (s ~ /[0-9]{4}/) sub(/[0-9][0-9][0-9]($|,)/, ",&", s); return s }
# GitHub renders $\color{...}{...}$ as coloured text; zero stays plain so real changes stand out.
function colour(c, sign, n,   s) { if (!n) return "0"; s = commas(n); gsub(/,/, "{,}", s); return "$\\color{" c "}{" sign s "}$" }
END {
  n = split("Runtime code|Support code (scripts, tool config)|Tests|Documentation|Agent instructions (skills, CLAUDE.md)|Config, build and CI|Generated (lockfile, migrations)|Other", order, "|")
  print "| Category | Files | Lines added | Lines removed |"
  print "|---|---:|---:|---:|"
  for (i = 1; i <= n; i++) {
    c = order[i]; if (!files[c]) continue
    printf "| %s | %d | %s | %s |\n", c, files[c], colour("green", "+", plus[c]), colour("red", "-", minus[c])
  }
  printf "| **Total** | **%d** | %s | %s |\n", tf, colour("green", "+", tp), colour("red", "-", tm)
}'
