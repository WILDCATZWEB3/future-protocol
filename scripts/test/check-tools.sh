#!/usr/bin/env bash
set -e
for cmd in rustc cargo solana solana-test-validator anchor node pnpm psql; do
  if command -v "$cmd" >/dev/null 2>&1; then
    printf "%-24s %s\n" "$cmd" "$($cmd --version 2>&1 | head -n 1)"
  else
    printf "%-24s MISSING\n" "$cmd"
  fi
done
