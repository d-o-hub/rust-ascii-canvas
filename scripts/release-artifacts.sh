#!/usr/bin/env bash
# release-artifacts.sh — read the independently-versioned artifact versions.
#
# Source it from release-notes.sh; do not execute it (it defines functions and
# nothing else):
#
#   # shellcheck disable=SC1091 # resolved at runtime from this script's directory
#   source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/release-artifacts.sh"
#
# For rust-ascii-canvas the versioned artifacts are:
#   - the WASM binary (versioned by the git tag, from the VERSION file)
#   - the web package (web/package.json version)
#   - the root npm package (package.json version)
set -euo pipefail

# shellcheck disable=SC1091 # resolved at runtime from this script's directory
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

# json_version <file> — the top-level "version" value in a package.json.
# Empty when the file or key is absent.
json_version() {
    [[ -f "$1" ]] || return 0
    sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" | head -n 1
}

# artifact_version_table <tag> — one markdown row per independently-versioned
# artifact, read from the tree the release is cut from.
artifact_version_table() {
    local tag="$1" version
    printf '| WASM binary (release tag) | %s |\n' "$tag"
    version="$(dh_version "$ROOT")"
    printf '| VERSION (single source of truth) | %s |\n' "${version:-not declared}"
    version="$(json_version "$ROOT/package.json")"
    printf '| Root npm package (package.json) | %s |\n' "${version:-not declared}"
    version="$(json_version "$ROOT/web/package.json")"
    printf '| Web package (web/package.json) | %s |\n' "${version:-not declared}"
}
