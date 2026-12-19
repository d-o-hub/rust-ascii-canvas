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
    if [[ "$lowered" =~ ^[a-z]+(\([^)]*\))?!: ]]; then
        printf 'breaking'
    elif [[ "$lowered" =~ ^feat(\([^)]*\))?: ]]; then
        printf 'feature'
    elif [[ "$lowered" =~ ^(fix|perf)(\([^)]*\))?: ]]; then
        printf 'fix'
    elif [[ "$lowered" =~ ^(docs|chore|test|refactor|ci|build|style|revert)(\([^)]*\))?: ]]; then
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
    local hash subject class
    while IFS= read -r hash; do
        [ -n "$hash" ] || continue
        subject="$(git log --format=%s -n 1 "$hash")"
        class="$(class_of_subject "$subject")"
        classes+=("$class")
        commits=$((commits + 1))
        case "$class" in
            breaking) breaking=true; release_worthy=$((release_worthy + 1)) ;;
            feature) feature=true; release_worthy=$((release_worthy + 1)) ;;
            fix) fix=true; release_worthy=$((release_worthy + 1)) ;;
        esac
    done < <(git log --no-merges --format='%H' "$range")

    local highest bump next=""
    highest="$(max_class "${classes[@]:-none}")"
    bump="$(bump_type "$highest" "$current")"
    if [ "$bump" != "none" ]; then
        next="$(apply_bump "$current" "$bump")"
    fi

    if [ "$format" = "json" ]; then
        printf '{"basis":"%s","current":"%s","bump":"%s","next":"%s","commits":%s,"release_worthy":%s,"breaking":%s,"feature":%s,"fix":%s}\n' \
            "${basis:-none}" "$current" "$bump" "$next" "$commits" "$release_worthy" \
            "$breaking" "$feature" "$fix"
    else
        printf 'basis=%s\ncurrent=%s\nbump=%s\nnext=%s\ncommits=%s\nrelease_worthy=%s\nbreaking=%s\nfeature=%s\nfix=%s\n' \
            "${basis:-none}" "$current" "$bump" "$next" "$commits" "$release_worthy" \
            "$breaking" "$feature" "$fix"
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
