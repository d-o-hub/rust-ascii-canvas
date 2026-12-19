# Releasing

Releases are cut from `main` by tagging a commit whose `VERSION` file is that
tag: the tag must equal the version, and the preflight fails otherwise. In the
ordinary case the tag is created *for* you — `auto-release.yml` derives the next
version from the conventional commits, opens a release pull request, and tags it
once that pull request is merged (see "Cutting a release"). Nothing publishes
unless the tagged commit passes the full verification suite and the WASM build
succeeds.

## One-time setup

- **Enable release immutability** (repository **Settings → General → Releases →
  *Enable release immutability***). With it on, publishing locks the release
  assets and the associated tag, and GitHub mints a **release attestation**
  (`gh release verify <tag>`). The workflow needs no change.
- **The WASM binary ships as a GitHub Release asset only.** It is not published
  to npm or crates.io. The release asset is `ascii-canvas-<version>.wasm` plus
  `checksums.txt`.
- **A tag run executes the workflow file from the tagged commit; a dispatched
  recovery executes the file from `main` and the payload from the tag.** A
  `release.yml` fix therefore applies to an already-pushed tag without moving it:
  `gh workflow run release.yml -f tag=<tag>` runs the fixed file against the
  tagged commit, reusing an existing immutable Release.

## Cutting a release

The ordinary path is automatic. A push to `main` first runs the strict
`verify.yml` workflow. Only the successful workflow run for the exact current
`main` commit can start `auto-release.yml`. After at least three release-worthy
commits since the last published release, it derives the next version from the
conventional commits and opens — or refreshes — a `chore(release): vX.Y.Z` pull
request that applies it.

The bump pull request is opened by `github-actions[bot]`, so GitHub queues its
`pull_request` workflows as `action_required` until a maintainer approves them.
Merging that pull request puts the version on `main`; the next successful main
gate's `ship` job dispatches a candidate release, and `release.yml` creates the
tag only after strict preflight and the WASM build pass.

`scripts/release-derive.sh` is the single source of truth for the derivation and
the bump. `next` emits it as JSON, `eligible` applies the batch threshold, and
`prepare <version>` applies it to the VERSION file and propagates to all pins
(Cargo.toml, package.json, web/package.json).

### Bump rules

| Commits since the last tag | Bump |
|---|---|
| `!` subject or a `BREAKING CHANGE:`/`BREAKING-CHANGE:` footer | major at >= 1.0, minor at 0.x |
| `feat` | minor |
| `fix`, `perf` | patch |
| a subject that is not a conventional commit | patch |
| docs, chore, test, refactor, ci, build, style, revert | nothing on its own |
| a merge commit | nothing — the log is read with `--no-merges` |
| a rename of a shipped surface (`src/`, `Cargo.toml`, `VERSION`, `web/src/`, `package.json`, `web/package.json`, `do-harness.toml`) with no `Rename-Confirmed:` trailer and no breaking marker in the range | `held-rename`: auto-release proposes nothing until a human confirms; once confirmed it is breaking → major at >= 1.0, minor at 0.x |
| the same rename confirmed by a `Rename-Confirmed:` trailer or a `!`/`BREAKING CHANGE:` marker | breaking → major at >= 1.0, minor at 0.x |
| an internal rename (tests, benches, docs, plans, scripts, .github, *.md, e2e) | nothing on its own |

The batch threshold is 3 release-worthy commits. A maintainer may dispatch
`auto-release.yml` with `force=true` to release a smaller batch, but the exact
main commit must still have a successful verify gate.

Under [SemVer 2.0.0 §4](https://semver.org/spec/v2.0.0.html), version zero is
initial development. This project uses `0.(y+1).0` for features and breaking
changes once it reaches `0.1.0`.

### Ambiguous changes: renames

A rename can be read as either a breaking change or a harmless move depending on
who reviews it, and a `refactor` or `fix` subject will not say which. The safe
default is to treat a rename of a **shipped surface** as ambiguous until a human
confirms it. Git's own rename detection (`git log -M`) over the same commit
range as the bump finds the candidates; internal files (tests, docs, plans,
scripts, tooling) are never considered. A candidate is classed by what moved,
not by what the subject claims:

- **Shipped surfaces:** `src/` (the Rust/WASM public API), `Cargo.toml`,
  `Cargo.lock`, `VERSION`, `web/src/` (the web application), `package.json`,
  `web/package.json`, and `do-harness.toml`.
- **Unconfirmed rename** → `bump=held-rename`: auto-release opens no release
  pull request, retires any stale proposal, and `ship` refuses to tag until the
  rename is confirmed. A range that already derives as breaking is not held —
  the rename then ships under the breaking bump.
- **Confirmation** is a commit-level signal the hermetic derivation can see: a
  `Rename-Confirmed:` trailer anywhere in the range, or a `!` breaking subject /
  `BREAKING CHANGE:` footer on the renaming commit itself. Confirmed renames are
  breaking: they force the major (minor at 0.x) bump exactly as a `!` subject
  would.
- To unblock a held release, push a commit adding `Rename-Confirmed:` to the
  commit that performed the rename (or to a follow-up review commit); the next
  main gate re-derives and proposes the breaking bump.

### What the automation does

- `prepare` derives the basis from the tags first, then asks
  `scripts/release_identity.py receipt` whether *that basis* is finished. A
  release is finished only when its completion receipt exists: an immutable,
  non-draft GitHub Release carrying exactly the WASM asset plus `checksums.txt`,
  and a `release/verified/<tag>` commit status from `github-actions[bot]` whose
  target is a successful `release.yml` run of this repository at the tag's commit.
  A bump of `none` opens no pull request. A bump of `pending` — `main` carries a
  version that has no tag — means the missing step is a tag rather than a bump,
  so it goes straight to `ship`. A bump of `pending-release` — the basis tag
  exists but its release has no completion receipt — derives no version at all.
  Otherwise it applies the version with `release-derive.sh prepare`, pushes
  `release/vX.Y.Z`, and opens the pull request with the derived basis in its body.
- `ship` starts the pipeline with
  `gh workflow run release.yml -f tag=vX.Y.Z`
  and creates nothing itself: the tag is written by `release.yml`'s
  `tag-candidate` job, *after* strict preflight and the WASM build pass, and only
  while the resolved commit is still the current green `main` head.
- A maintainer merges the release pull request. A pull request opened with
  `GITHUB_TOKEN` starts its checks in an **approval required** state, so that
  click is the one step the automation cannot take for itself.

### Release modes, the tag boundary, and the receipt

`release.yml` resolves its mode from the remote before it touches anything
(`scripts/release_identity.py resolve`) and prints the decision:

| trigger | mode | release commit | writes |
|---|---|---|---|
| `v*` tag push | `tagged` | the tag's peeled commit, which must equal the pushed commit | nothing before publication |
| dispatch with `tag` naming a new tag | `candidate` | the current `main` head, with a successful `verify.yml` push run | creates `refs/tags/<tag>` after preflight and the build |
| dispatch with `tag` naming an existing tag | `tagged` (recovery) | the existing tag's peeled commit; the dispatch must run on `main` | nothing: an existing Release is reused only when it is immutable with exactly the expected assets |
| dispatch with no `tag` | `dry-run` | the current `main` head | nothing, and `publish=true` is refused |

The release SHA is always derived from a git ref (the `main` head or a tag
peel), never from a user-supplied value.

Every payload checkout uses the resolved commit, while the control-plane scripts
(`release_identity.py`, `release-notes.sh`, `release-impact-matrix.sh`) come from
the workflow source, so a pipeline fix applies to an older tag without changing
the payload.

The last job is `release-complete`. It requires `verify-published` to be proved
from the consumer's side, then posts `release/verified/<tag>` on the release
commit with this run as its target. `receipt` reads that status; without it,
`auto-release` keeps the next derivation held.

### A candidate that `main` has moved past

A candidate release is tagged only while its commit is still the tip of `main`.
When another pull request merges during the build, the `tag-candidate` job stops
with:

```
release_identity: main advanced to <head>;
the candidate <sha> is no longer current
```

That is the pipeline working, not a broken build. **Recovery is automatic.**
Every push to `main` re-derives the next version and dispatches its own
candidate. Do not re-run the failed workflow, and never create or move the tag
by hand against an older commit.

### A red run files its own issue

The `report-failure` job runs after every other job (`if: always()`) and files
one issue through `scripts/release_failure_report.py`:

- a **failure** issue when any job concluded `failure` or `timed_out`;
- a **warning** issue when every job passed but the run carries `warning`
  annotations;
- nothing at all for a green run with no warnings — and a green run **closes**
  the issue an earlier red run opened for the same release.

### Releasing by hand

For the normal manual override, dispatch `auto-release.yml` on `main` with
`force=true`. To release a version that is already on `main`, dispatch
`release.yml` as a candidate:

```bash
gh workflow run auto-release.yml --ref main -f force=true
gh workflow run release.yml --ref main -f tag=vX.Y.Z
```

For a tag that already exists, dispatch the recovery path:

```bash
gh workflow run release.yml --ref main -f tag=vX.Y.Z
```

An untagged `release.yml` dispatch is a build-and-verify dry run. It never
publishes and never tags.

### Verifying a download

```bash
gh release download v0.1.6 --repo d-o-hub/rust-ascii-canvas
sha256sum -c checksums.txt                       # is the download intact?
gh release verify v0.1.6 --repo d-o-hub/rust-ascii-canvas
gh attestation verify ascii-canvas-0.1.6.wasm \
  --repo d-o-hub/rust-ascii-canvas              # who built it, from which commit?
```

### Release notes

The `release` job routes every published body through `scripts/release-notes.sh`.
The shape is fixed:

| Section | Content |
|---|---|
| opening | one paragraph: what ascii-canvas is, and what this version ships |
| `## Breaking changes` | the migration steps, or an explicit `None.` |
| `## Install` | every channel, pinned to the tag |
| `## Verify the download` | `checksums.txt`, plus what each attestation proves |
| `## Requirements` | platforms, toolchain versions |
| `## Known limitations` | what this release does not do yet |
| `## Consumer Impact` | the Consumer Impact Matrix |
| `## Artifacts` | the version of each versioned artifact |
| `## Changes` | the merged pull requests, grouped by conventional-commit type |

The header above `## Changes` comes from `docs/releases/<tag>.md` when it exists
at the tagged commit, otherwise `.github/release-notes-template.md` with
`{{TAG}}` and `{{VERSION}}` substituted. The release pull request seeds
`docs/releases/v<next>.md` as a byte-identical copy of the template.
