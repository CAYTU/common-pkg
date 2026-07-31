#!/usr/bin/env bash
# Prints the release notes for a tag: the commit subjects since the previous
# release, plus a compare link. Used by the release workflow and by the
# backfill script, so both produce the same body.
#
#   scripts/release-notes.sh v3.3.1 [previous-tag]
set -euo pipefail

TAG="${1:?usage: release-notes.sh <tag> [previous-tag]}"
PREV="${2:-$(git describe --tags --abbrev=0 "${TAG}^" 2>/dev/null || true)}"
MAX=200

# --no-merges drops "Merge pull request #12 from ...": the branch's own commits
# say what changed. Reading the log rather than the merged PRs is deliberate,
# since work lands on main as direct commits too.
RANGE="$TAG"
[ -n "$PREV" ] && RANGE="${PREV}..${TAG}"

ALL=$(git log --no-merges --pretty=format:'- %s' "$RANGE" || true)

# The version bump is the release, not a change in it.
ALL=$(printf '%s\n' "$ALL" | grep -viE '^- bump (version )?to ' || true)

COUNT=$(printf '%s\n' "$ALL" | grep -c '^- ' || true)
CHANGES=$(printf '%s\n' "$ALL" | head -n "$MAX")

if [ "$COUNT" -eq 0 ]; then
  echo "- Version bump only, no code changes."
else
  printf '%s\n' "$CHANGES"
  [ "$COUNT" -gt "$MAX" ] && echo "- ... and $((COUNT - MAX)) earlier commits."
fi

if [ -n "$PREV" ]; then
  echo
  echo "Full changelog: https://github.com/${GITHUB_REPOSITORY:-CAYTU/common-pkg}/compare/${PREV}...${TAG}"
fi
