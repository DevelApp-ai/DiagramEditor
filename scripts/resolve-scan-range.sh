#!/usr/bin/env bash
set -euo pipefail

: "${GITHUB_OUTPUT:?GITHUB_OUTPUT is required}"
: "${GITHUB_SHA:?GITHUB_SHA is required}"

if [ "${EVENT_NAME:-}" = "pull_request" ]; then
  base="${PR_BASE:-}"
  head="${PR_HEAD:-$GITHUB_SHA}"
else
  base="${PUSH_BEFORE:-}"
  head="${PUSH_AFTER:-$GITHUB_SHA}"
fi

if [ -z "$head" ]; then
  head="$GITHUB_SHA"
fi

if ! head_commit=$(git rev-parse --verify "${head}^{commit}" 2>/dev/null); then
  echo "Scan head $head is not a commit" >&2
  exit 1
fi

if [ -n "$base" ]; then
  if ! base_commit=$(git rev-parse --verify "${base}^{commit}" 2>/dev/null); then
    echo "Scan base $base is unavailable; scanning full history up to $head_commit"
    base=""
  elif [ "$base_commit" = "$head_commit" ]; then
    echo "Scan base and head are the same; scanning full history up to $head_commit"
    base=""
  else
    base="$base_commit"
  fi
fi

printf 'base=%s\nhead=%s\n' "$base" "$head_commit" >> "$GITHUB_OUTPUT"
