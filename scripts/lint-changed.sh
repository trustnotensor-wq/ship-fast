#!/usr/bin/env bash
# Lint only the TypeScript files that differ from the default branch and/or
# are currently modified/staged/untracked in the working tree.
# Much faster than the full-repo `bun run lint` during day-to-day development.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

# Resolve the branch to diff against. Prefer this branch's own upstream
# (e.g. origin/develop while working on develop) so we only see files that
# actually differ from where this branch is synced — not hundreds of commits
# of unrelated history from a long-diverged origin/main. Fall back to
# origin/main, then origin/develop, if no upstream is configured.
base_ref=""
upstream="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"
if [ -n "$upstream" ] && git rev-parse --verify --quiet "$upstream" >/dev/null; then
  base_ref="$upstream"
else
  for candidate in origin/main origin/develop; do
    if git rev-parse --verify --quiet "$candidate" >/dev/null; then
      base_ref="$candidate"
      break
    fi
  done
fi

files=""

if [ -n "$base_ref" ]; then
  merge_base="$(git merge-base HEAD "$base_ref" 2>/dev/null || true)"
  if [ -n "$merge_base" ]; then
    files+="$(git diff --name-only --diff-filter=ACMR "$merge_base" -- . || true)"
    files+=$'\n'
  fi
fi

# Staged, unstaged, and untracked files (git status --porcelain), excluding deletions.
while IFS= read -r line; do
  [ -z "$line" ] && continue
  status="${line:0:2}"
  path="${line:3}"
  # Renames look like "R  old -> new"; keep only the new path.
  case "$path" in
    *" -> "*) path="${path#*" -> "}" ;;
  esac
  case "$status" in
    *D*) continue ;; # skip deleted files (staged or unstaged)
  esac
  files+="$path"$'\n'
done < <(git status --porcelain)

# Dedupe, keep only existing .ts/.tsx files. `|| true` guards against
# grep/pipefail exiting non-zero when there are simply no matches.
changed_files="$(printf '%s\n' "$files" | grep -E '\.(ts|tsx)$' | sort -u | while IFS= read -r f; do
  [ -f "$f" ] && printf '%s\n' "$f"
done)" || true

if [ -z "$changed_files" ]; then
  echo "lint:changed — no changed TypeScript files to lint."
  exit 0
fi

echo "lint:changed — linting $(printf '%s\n' "$changed_files" | wc -l | tr -d ' ') changed file(s):"
printf '%s\n' "$changed_files"

printf '%s\n' "$changed_files" | xargs vp lint
