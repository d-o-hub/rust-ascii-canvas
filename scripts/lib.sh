#!/usr/bin/env bash
# lib.sh — shared helpers for the repository's shell scripts.
#
# Source it; do not execute it:
#
#   # shellcheck disable=SC1091 # resolved at runtime from this script's directory
#   source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
#
# Three properties matter, because every caller runs under `set -euo pipefail`:
#   - sourcing defines functions and nothing else: no output, no variable
#     assignment, no `cd`, no dependency on the caller's working directory;
#   - every path is derived from this file's own location (`BASH_SOURCE`), never
#     from `$PWD`, so a caller works when invoked from anywhere;
#   - each helper keeps its callers' existing semantics exactly, including the
#     fail-open/fail-closed policy (SKIP in a dev checkout, FAIL when the caller
#     demands real gates).
#
# Policy stays with the caller. This file holds only the mechanics the scripts
# were duplicating verbatim; the SKIP/FAIL message, its remediation hint, and
# whether a missing tool is fatal are decisions each script still makes, because
# they are its contract, not shared code.

# dh_repo_root — absolute path to the repository root, derived from this file's
# own location. Prints the path; it never changes the caller's directory.
dh_repo_root() {
    local root
    root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)" || return 1
    printf '%s\n' "$root"
}

# dh_require_tools — is a missing external tool a hard failure in this run?
#
# The shared fail-open/fail-closed policy: a dev checkout SKIPs (exit 0 with a
# SKIP marker the runner surfaces as a warned sensor), while CI and any caller
# that sets DO_HARNESS_REQUIRE_TOOLS=1 turn the same condition into a FAIL.
dh_require_tools() {
    [[ "${CI:-}" == "true" || "${DO_HARNESS_REQUIRE_TOOLS:-}" == "1" ]]
}

# dh_sha256_of <file> — lowercase hex SHA-256 of <file>, or empty when no
# hashing tool is installed. The fallback order is the portable one
# (coreutils, then macOS/Perl `shasum`, then `openssl`).
dh_sha256_of() {
    local file="$1"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$file" | awk '{print $1}'
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$file" | awk '{print $1}'
    elif command -v openssl >/dev/null 2>&1; then
        openssl dgst -sha256 "$file" | awk '{print $NF}'
    fi
}

# dh_version [root] — the version from <root>/VERSION (the single source of
# truth for this repository). Prints the bare semver (e.g. `0.1.5`).
dh_version() {
    local root="${1:-}"
    if [[ -z "$root" ]]; then
        root="$(dh_repo_root)" || return 1
    fi
    tr -d '[:space:]' < "$root/VERSION"
}

# dh_tag [root] — the release tag form of the version (`v` + semver).
dh_tag() {
    local root="${1:-}"
    printf 'v%s\n' "$(dh_version "$root")"
}
