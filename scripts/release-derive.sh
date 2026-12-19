#!/usr/bin/env bash
# release-derive.sh — derive the next version from conventional commits.
#
# rust-ascii-canvas uses the VERSION file as the single source of truth (not a
# do-harness CLI binary). This script fills the same role as
# `do-harness release next|eligible|prepare` in the do-harness repository:
#
#   next [--published <tag>[,<tag>...]] [--format json]
#       Derive the next version from the conventional commits since the last
#       release tag. Prints JSON with: basis, current, bump, next, commits,
#       release_worthy, breaking, feature, fix.
#
#   eligible <release_worthy> <bump> [--force]
#       Answer the batch-threshold question: is this derivation worth a
#       release pull request? Prints `true` or `false`.
#
#   prepare <version>
#       Apply <version> to VERSION and propagate to all pins
#       (Cargo.toml, package.json, web/package.json).
#
# Bump rules (pre-1.0: minor is the major bump):
#   - `!` subject or BREAKING CHANGE footer  -> major at >= 1.0, minor at 0.x
#   - `feat`                                 -> minor
#   - `fix`, `perf`                          -> patch
#   - non-conventional subject               -> patch
#   - docs, chore, test, refactor, ci, etc.  -> nothing on its own
#   - merge commits                          -> nothing (read with --no-merges)
#
# Rename detection:
#   - A rename of a shipped surface (src/, Cargo.toml, VERSION, web/src/,
#     package.json, web/package.json, do-harness.toml) with no `Rename-Confirmed:`
#     trailer and no breaking marker in the range -> `held-rename`: no version
#     is proposed until a human confirms.
#   - A `Rename-Confirmed:` trailer anywhere in the range confirms the rename;
#     it then ships as breaking (major at >= 1.0, minor at 0.x).
#   - Internal renames (tests/, docs/, scripts/, .github/, *.md, etc.) never
#     hold a release.
#
# Batch threshold: at least 3 release-worthy commits since the last tag, unless
# --force is passed.

set -euo pipefail

export LC_ALL=C

# shellcheck disable=SC1091 # resolved at runtime from this script's directory
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

ROOT="$(dh_repo_root)"
cd "$ROOT"

die() {
    printf 'release-derive: %s\n' "$1" >&2
    exit 1
}

# The highest release tag reachable from HEAD, by version order.
latest_tag() {
    git tag --merged HEAD --list 'v[0-9]*' --sort=-v:refname 2>/dev/null \
        | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1 || true
}

# Classify one commit subject into a bump class.
class_of_subject() {
    local subject="$1" lowered
    lowered="$(printf '%s' "$subject" | tr '[:upper:]' '[:lower:]')"
    # Use grep -E for reliable regex matching (bash =~ has quoting issues with parens).
    if printf '%s' "$lowered" | grep -qE '^[a-z]+(\([^)]*\))?!:'; then
        printf 'breaking'
    elif printf '%s' "$lowered" | grep -qE '^feat(\([^)]*\))?:'; then
        printf 'feature'
    elif printf '%s' "$lowered" | grep -qE '^(fix|perf)(\([^)]*\))?:'; then
        printf 'fix'
    elif printf '%s' "$lowered" | grep -qE '^(docs|chore|test|refactor|ci|build|style|revert)(\([^)]*\))?:'; then
        printf 'none'
    else
        # A non-conventional subject is treated as a patch.
        printf 'fix'
    fi
}

# The highest bump class in a set: breaking > feature > fix > none.
max_class() {
    local result="none" c
    for c in "$@"; do
        case "$c" in
            breaking) result="breaking" ;;
            feature) [[ "$result" == "breaking" ]] || result="feature" ;;
            fix) [[ "$result" == "breaking" || "$result" == "feature" ]] || result="fix" ;;
        esac
    done
    printf '%s' "$result"
}

# Map a bump class to a semver bump type given the current version.
bump_type() {
    local class="$1" current="$2" major minor _
    IFS='.' read -r major minor _ <<<"$current"
    case "$class" in
        breaking)
            if [ "$major" -ge 1 ]; then
                printf 'major'
            else
                printf 'minor'
            fi
            ;;
        feature) printf 'minor' ;;
        fix) printf 'patch' ;;
        *) printf 'none' ;;
    esac
}

# Apply a bump type to a semver version.
apply_bump() {
    local version="$1" bump="$2" major minor patch
    IFS='.' read -r major minor patch <<<"$version"
    case "$bump" in
        major) printf '%s.0.0' "$((major + 1))" ;;
        minor) printf '%s.%s.0' "$major" "$((minor + 1))" ;;
        patch) printf '%s.%s.%s' "$major" "$minor" "$((patch + 1))" ;;
        *) printf '%s' "$version" ;;
    esac
}

# --- Rename detection -------------------------------------------------------

# Internal directories whose renames never affect consumers.
INTERNAL_ROOTS=(tests benches docs plans agents-docs .agents .claude .github scripts examples vendor e2e .devcontainer .opencode)

# is_internal_path <path> — true for a path that can never carry shipped surface.
is_internal_path() {
    local path="$1" root
    case "$path" in
        *.md) return 0 ;;
    esac
    for root in "${INTERNAL_ROOTS[@]}"; do
        case "$path" in
            "$root"/*) return 0 ;;
        esac
    done
    return 1
}

# shipped_surface_path <path> — true for a path whose rename can break a
# consumer contract. For rust-ascii-canvas the shipped surfaces are:
#   - src/           (the Rust/WASM public API)
#   - Cargo.toml, Cargo.lock, VERSION (package manifest and version)
#   - web/src/       (the web application source)
#   - package.json, web/package.json (npm package manifests)
#   - do-harness.toml (harness contract)
# Everything else — tests, benches, docs, scripts, CI, internal modules — is
# not a consumer contract, so its renames do not hold a release.
shipped_surface_path() {
    local path="$1"
    case "$path" in
        Cargo.toml|Cargo.lock|VERSION|do-harness.toml|package.json|web/package.json)
            return 0
            ;;
        src/*|web/src/*)
            return 0
            ;;
    esac
    return 1
}

# detect_renames <range> — scan for unconfirmed shipped-surface renames.
# Prints "true <old> -> <new>" for the first unconfirmed rename, or "false".
# Internal-file renames never register. The confirmation marker is range-level:
# a `Rename-Confirmed:` trailer in a follow-up review commit is the natural way
# a human approves a rename.
detect_renames() {
    local range="$1" line rest old new
    local unconfirmed=false first_path=""
    while IFS= read -r line; do
        case "$line" in
            R*)
                rest="${line#R}"
                # Skip the similarity score (e.g. "100\told\tnew")
                rest="${rest#*$'\t'}"
                old="${rest%%$'\t'*}"
                new="${rest#*$'\t'}"
                # Both sides internal: never registers.
                if is_internal_path "$old" && is_internal_path "$new"; then
                    continue
                fi
                if shipped_surface_path "$old" || shipped_surface_path "$new"; then
                    unconfirmed=true
                    if [ -z "$first_path" ]; then
                        first_path="$old -> $new"
                    fi
                fi
                ;;
        esac
    done < <(git log --no-merges --format=%H --name-status -M "$range" 2>/dev/null)
    if [ "$unconfirmed" = true ]; then
        printf 'true %s\n' "$first_path"
    else
        printf 'false\n'
    fi
}

# has_rename_trailer <range> — true when any commit body in the range carries
# a `Rename-Confirmed:` trailer.
has_rename_trailer() {
    local range="$1" body
    while IFS= read -r body; do
        case "$body" in
            Rename-Confirmed:*) return 0 ;;
        esac
    done < <(git log --no-merges --format=%b "$range" 2>/dev/null)
    return 1
}

# has_breaking_footer <range> — true when any commit body in the range carries
# a `BREAKING CHANGE:` or `BREAKING-CHANGE:` footer.
has_breaking_footer() {
    local range="$1" body
    while IFS= read -r body; do
        case "$body" in
            'BREAKING CHANGE:'*|'BREAKING-CHANGE:'*) return 0 ;;
        esac
    done < <(git log --no-merges --format=%b "$range" 2>/dev/null)
    return 1
}

cmd_next() {
    local published="" format="text"
    while [ $# -gt 0 ]; do
        case "$1" in
            --published)
                published="${2:-}"
                shift 2
                ;;
            --format)
                format="${2:-text}"
                shift 2
                ;;
            *)
                die "unknown argument: $1"
                ;;
        esac
    done

    local basis current range
    basis="$(latest_tag)"
    current="$(dh_version)"

    # If a basis tag exists but was not declared published, the previous
    # release is unfinished: hold the derivation.
    if [ -n "$basis" ] && [ -n "$published" ] && [[ ",${published}," != *",${basis},"* ]]; then
        if [ "$format" = "json" ]; then
            printf '{"basis":"%s","current":"%s","bump":"pending-release","next":"","commits":0,"release_worthy":0,"breaking":false,"feature":false,"fix":false}\n' \
                "$basis" "$current"
        else
            printf 'basis=%s\ncurrent=%s\nbump=pending-release\n' "$basis" "$current"
        fi
        return 0
    fi

    # If the current VERSION already differs from the basis tag, the version
    # is on main and waiting for its tag.
    if [ -n "$basis" ] && [ "$current" != "${basis#v}" ]; then
        if git ls-remote --exit-code --tags origin "refs/tags/v${current}" >/dev/null 2>&1; then
            : # tag exists; normal derivation
        else
            if [ "$format" = "json" ]; then
                printf '{"basis":"%s","current":"%s","bump":"pending","next":"","commits":0,"release_worthy":0,"breaking":false,"feature":false,"fix":false}\n' \
                    "$basis" "$current"
            else
                printf 'basis=%s\ncurrent=%s\nbump=pending\n' "$basis" "$current"
            fi
            return 0
        fi
    fi

    if [ -n "$basis" ]; then
        range="${basis}..HEAD"
    else
        range="HEAD"
    fi

    local commits=0 release_worthy=0 breaking=false feature=false fix=false
    local classes=()
    local hash subject body class
    while IFS= read -r hash; do
        [ -n "$hash" ] || continue
        subject="$(git log --format=%s -n 1 "$hash")"
        body="$(git log --format=%b -n 1 "$hash")"
        class="$(class_of_subject "$subject")"
        # Check the commit body for BREAKING CHANGE: / BREAKING-CHANGE: footers.
        while IFS= read -r line; do
            case "$line" in
                'BREAKING CHANGE:'*|'BREAKING-CHANGE:'*)
                    class="breaking"
                    break
                    ;;
            esac
        done <<<"$body"
        classes+=("$class")
        commits=$((commits + 1))
        case "$class" in
            breaking) breaking=true; release_worthy=$((release_worthy + 1)) ;;
            feature) feature=true; release_worthy=$((release_worthy + 1)) ;;
            fix) fix=true; release_worthy=$((release_worthy + 1)) ;;
        esac
    done < <(git log --no-merges --format='%H' "$range")

    # --- Rename detection ---------------------------------------------------
    local rename_result rename_unconfirmed=false rename_path=""
    rename_result="$(detect_renames "$range")"
    case "$rename_result" in
        true\ *)
            rename_unconfirmed=true
            rename_path="${rename_result#true }"
            ;;
    esac

    local rename_trailer=false
    if has_rename_trailer "$range"; then
        rename_trailer=true
    fi

    # A confirmed rename (Rename-Confirmed: trailer anywhere in the range)
    # ships as breaking.
    if [ "$rename_unconfirmed" = true ] && [ "$rename_trailer" = true ]; then
        breaking=true
        release_worthy=$((release_worthy + 1))
        classes+=("breaking")
    fi

    local highest bump next=""
    highest="$(max_class "${classes[@]:-none}")"
    bump="$(bump_type "$highest" "$current")"

    # An unconfirmed shipped-surface rename with no breaking marker holds the
    # release: no version is proposed until a human confirms.
    if [ "$rename_unconfirmed" = true ] && [ "$breaking" = false ]; then
        bump="held-rename"
        next=""
    elif [ "$bump" != "none" ]; then
        next="$(apply_bump "$current" "$bump")"
    fi

    if [ "$format" = "json" ]; then
        printf '{"basis":"%s","current":"%s","bump":"%s","next":"%s","commits":%s,"release_worthy":%s,"breaking":%s,"feature":%s,"fix":%s,"rename_unconfirmed":%s,"rename_path":"%s"}\n' \
            "${basis:-none}" "$current" "$bump" "$next" "$commits" "$release_worthy" \
            "$breaking" "$feature" "$fix" "$rename_unconfirmed" "$rename_path"
    else
        printf 'basis=%s\ncurrent=%s\nbump=%s\nnext=%s\ncommits=%s\nrelease_worthy=%s\nbreaking=%s\nfeature=%s\nfix=%s\nrename_unconfirmed=%s\nrename_path=%s\n' \
            "${basis:-none}" "$current" "$bump" "$next" "$commits" "$release_worthy" \
            "$breaking" "$feature" "$fix" "$rename_unconfirmed" "$rename_path"
    fi
}

cmd_eligible() {
    local release_worthy="${1:-0}" bump="${2:-none}" force="false"
    shift 2 2>/dev/null || shift $#
    while [ $# -gt 0 ]; do
        case "$1" in
            --force) force="true"; shift ;;
            *) die "unknown argument: $1" ;;
        esac
    done

    case "$bump" in
        major|minor|patch) ;;
        *) printf 'false\n'; return 0 ;;
    esac

    if [ "$force" = "true" ]; then
        printf 'true\n'
        return 0
    fi

    # Batch threshold: at least 3 release-worthy commits.
    if [ "$release_worthy" -ge 3 ]; then
        printf 'true\n'
    else
        printf 'false\n'
    fi
}

cmd_prepare() {
    local version="${1:-}"
    [ -n "$version" ] || die "prepare requires a version"
    [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] ||
        die "version '$version' is not plain MAJOR.MINOR.PATCH"

    printf '%s\n' "$version" > VERSION
    bash scripts/propagate-version.sh
    echo "prepared version $version"
}

main() {
    local command="${1:-}"
    [ $# -gt 0 ] && shift
    case "$command" in
        next) cmd_next "$@" ;;
        eligible) cmd_eligible "$@" ;;
        prepare) cmd_prepare "$@" ;;
        *)
            echo "usage: release-derive.sh {next|eligible|prepare} [args]" >&2
            exit 2
            ;;
    esac
}

main "$@"
