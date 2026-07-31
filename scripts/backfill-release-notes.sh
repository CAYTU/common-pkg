#!/usr/bin/env bash
# Rewrites the releases whose body is still the "Automated release by GitHub
# Actions" placeholder, using the same generator as the workflow. Releases with
# real notes are left alone.
#
#   scripts/backfill-release-notes.sh            # print what would change
#   scripts/backfill-release-notes.sh --apply    # write it
set -euo pipefail

APPLY=false
[ "${1:-}" = "--apply" ] && APPLY=true

PLACEHOLDER="Automated release by GitHub Actions"
HERE=$(cd "$(dirname "$0")" && pwd)

# The API 503s now and then over a run this long. Retry, and on a hard failure
# leave the release alone and keep going: a re-run picks up whatever is still
# holding the placeholder.
retry() {
  local n=0
  until "$@"; do
    n=$((n + 1))
    [ "$n" -ge 3 ] && return 1
    sleep $((n * 2))
  done
}

git fetch --tags --quiet

gh release list --limit 500 --json tagName --jq '.[].tagName' | while read -r tag; do
  if ! git rev-parse -q --verify "refs/tags/$tag" >/dev/null; then
    echo "skip $tag (no such tag locally)"
    continue
  fi

  if ! body=$(retry gh release view "$tag" --json body --jq .body); then
    echo "FAILED $tag (could not read it)"
    continue
  fi

  if ! printf '%s' "$body" | grep -qF "$PLACEHOLDER"; then
    echo "skip $tag (already has notes)"
    continue
  fi

  notes=$("$HERE/release-notes.sh" "$tag")

  if $APPLY; then
    tmp=$(mktemp)
    printf '%s\n' "$notes" >"$tmp"
    if retry gh release edit "$tag" --notes-file "$tmp" >/dev/null; then
      echo "updated $tag"
    else
      echo "FAILED $tag (could not write it)"
    fi
    rm -f "$tmp"
  else
    echo "=== $tag"
    printf '%s\n\n' "$notes"
  fi
done
