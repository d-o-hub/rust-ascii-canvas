# Release Runbook

**Scope**: cutting a GitHub Release for ASCII Canvas via `.github/workflows/release.yml`.
**Pipeline style**: do-harness-style trust chain — proof before the tag, the tag before the
Release, a verified immutable Release before the completion receipt (ported in #357).
**Preflight**: `./scripts/release.sh` — read-only; never tags, pushes, or publishes.
**Related**: harness learnings [L-004](../agents-docs/harness.md#l-004--release-guard-rails-checked-git-tags-not-github-releases-2026-08-04) and [L-007](../agents-docs/harness.md#l-007--release-dispatched-without-a-version-bump-2026-08-08-2026-09-22).

## How the pipeline works

`.github/workflows/release.yml` resolves the release identity in `scripts/release_identity.py`.
The release SHA always comes from a git ref (the `main` head or a tag peel), never from a
user-supplied value, so no untrusted input reaches a checkout.

| Job | Role |
|---|---|
| `resolve` | Decides the mode and the exact commit every later job checks out. Runs from the workflow source (the dispatched ref). |
| `preflight` | Strict verification for `release_sha`: tag matches `VERSION`, version pins agree, full sensor suite green, WASM + web builds and tests pass. |
| `build` | Optimized WASM artifact (`wasm-pack` + `wasm-opt`) with checksums. |
| `attest` | Artifact attestation. |
| `tag-candidate` | Candidate mode only: creates `refs/tags/<tag>` at `release_sha` after re-proving it is still the current green `main` head. |
| `tag-ready` | Read-only: `refs/tags/<tag>^{commit} == release_sha`. |
| `release` | Creates the GitHub Release with generated notes and assets. |
| `verify-published` | Consumer-side proof: the Release's own assets verify (asset, checksums, attestation, immutability). |
| `release-complete` | Posts the `release/verified/<tag>` receipt on `release_sha`. |
| `report-failure` | Files or updates a GitHub issue when the run is red. |

### Modes

| Trigger | Mode | Behavior |
|---|---|---|
| Dispatch with **no** `tag` | `dry-run` | Builds and verifies from the `main` head; never tags, never publishes. |
| Dispatch with a **new** `tag` (`vX.Y.Z`) | `candidate` | `release_sha` = current `main` head. Requires a completed successful `verify.yml` **push** run on that head. `tag-candidate` creates the tag at the head after re-proving it is still current and green. |
| `v*` **tag push**, or dispatch with an **existing** `tag` | `tagged` | The tag alone names the commit. Recovery reuses the existing Release; it never moves a tag and never clobbers an immutable Release. |

Expected Release assets for `vX.Y.Z`: `ascii-canvas-X.Y.Z.wasm`, `checksums.txt`, and the
attestation verified by `verify-published`.

## Golden path

1. **Sync main**

   ```bash
   git checkout main && git pull --ff-only
   ```

2. **Release-prep PR** — `VERSION` is the single source of truth; edit it and propagate:

   ```bash
   # 1. Edit VERSION (e.g. 0.1.5 -> 0.2.0)
   ./scripts/propagate-version.sh    # writes Cargo.toml, package.json, web/package.json
   ./scripts/release.sh              # preflight: pins agree + target not already released
   ```

   The fast gate also runs `propagate-version.sh --check`, so pin drift fails CI.

3. **Verify + merge**

   ```bash
   npm run gate:fast          # full sensors run in CI on the PR
   # push branch → open PR → merge when green (squash; linear history)
   ```

4. **Wait for the candidate proof**

   Candidate mode requires a completed successful `verify.yml` **push** run on the exact
   `main` head you will tag. After the prep PR merges, confirm it:

   ```bash
   gh run list --workflow=verify.yml --branch main --limit 3
   ```

5. **Dry run first (optional but recommended)**

   ```bash
   gh workflow run release.yml -R d-o-hub/rust-ascii-canvas   # no tag = dry-run
   gh run watch
   ```

   `resolve` → `preflight` → `build` validate the pipeline from the `main` head without
   tagging or publishing.

6. **Real run (candidate mode)**

   ```bash
   gh workflow run release.yml -R d-o-hub/rust-ascii-canvas -f tag=vX.Y.Z
   gh run watch
   ```

   The workflow resolves the current green `main` head, re-verifies everything, creates
   `vX.Y.Z` at that commit, and publishes the Release with its WASM asset and checksums.

7. **Verify**

   ```bash
   gh release view vX.Y.Z
   gh release view vX.Y.Z --json assets --jq '.assets[].name'   # ascii-canvas-X.Y.Z.wasm, checksums.txt
   gh api repos/d-o-hub/rust-ascii-canvas/commits/main/check-runs --jq \
     '.check_runs[] | select(.name == "release/verified/vX.Y.Z") | .conclusion'
   ```

   A release is complete only when `verify-published` proves the asset set and
   `release-complete` has posted the `release/verified/vX.Y.Z` receipt on the release commit.

## Guard rails (what blocks a bad release)

- Tags are plain **`vMAJOR.MINOR.PATCH` only**. Prereleases and RCs are rejected
  (`require_tag` in `scripts/release_identity.py`); RC publication/promotion is unsupported.
- The tag must equal the `VERSION` file, and all version pins must agree
  (`propagate-version.sh --check`, enforced in `gate:fast` and again in `preflight`).
- A **candidate** release requires a green `verify.yml` push run on the exact `main` head
  and re-proves that head is still current immediately before creating the tag. If `main`
  moved during the build, the run reports *superseded* and does not retag — dispatch the
  newer head instead.
- A candidate **never moves an existing tag**. An immutable Release cannot be repaired;
  a deterministic preflight failure needs a forward fix and the next version (L-007).
- `wasm-opt` is required in CI; the release build compiles its own optimized WASM
  (`wasm-pack` + `wasm-opt`), `web/pkg` is gitignored.
- Version bumps land through PRs; the Release workflow only dispatches from `main`.

## Current state

- Latest release: **v0.1.5** (2026-10-15), cut with the pre-#357 process; its tag lives on
  the generated `release/v0.1.5-changelog` branch and is therefore not an ancestor of
  `main`. Releases from the do-harness-style pipeline (#357) tag the `main` head directly.
- `VERSION` on `main` was `0.1.5` at the time of the port; the next release needs a fresh
  bump PR before any dispatch.

## Rollback

**Obtain explicit human authorization before any production rollback.** Prepare
and verify the plan first; a safe-looking revert is not authorization to deploy it.

`main` is auto-deployed by Netlify on merge, so rollback goes through a reviewed PR, not a
direct push.

| Situation | Action |
|---|---|
| Bad behaviour on `main` | After authorization, revert the **squash commit** on a branch; normal PR checks/roast/merge precede Netlify deployment. A revert does not discard later unrelated fixes. |
| Bad behaviour in a release | After authorization, publish a new patch through the normal release procedure — never move an existing tag. An immutable Release is never edited or deleted in place. |
| RC rollback | Unsupported: no RC release workflow exists. Use shadow previews until one is implemented. |
| `.asc` / format incompatibility | **Escalate to a human.** Reverting code does not un-corrupt saved user files. |

```bash
# 1. Identify the bad squash commit and get human rollback authorization
gh pr list --state merged --limit 5

# 2. From a clean checkout, create a rollback branch from current main
git checkout main && git pull --ff-only
git switch -c rollback/<incident>
git revert <squash-sha>       # squash commits are not merge commits: NO -m
npm run gate:full

# 3. Push ONLY the branch; open a PR, run pr-roast, resolve findings/threads
git push -u origin HEAD
gh pr create
npm run gate:pr               # read-only; requires all checks green
# Only after the current-head roast is clean and all merge conditions hold:
gh pr merge <PR> --auto --squash

# 4. Confirm the deployment and rerun the production reproduction
gh run list --limit 5
```

**Rollback must be cheaper than debugging.** If a change cannot be reverted
cheaply, escalate the recovery plan and extend shadow verification; do not
pretend an unsupported RC workflow supplies a safety net.

## Failure playbook

| Symptom | Fix |
|---------|-----|
| `resolve` refuses: no successful `verify.yml` push run on the `main` head | Wait for the push-triggered `verify.yml` run on `main` to go green, then re-dispatch the candidate. |
| `tag-candidate` reports *superseded* | `main` advanced during the build. Do not re-run or re-point the tag; dispatch a candidate for the new head. |
| `Determine version` / preflight: tag does not match `VERSION`, or pins disagree | Open a release-prep PR that bumps all pins, merge it, then re-dispatch (L-007). |
| `WASM Build` fails with `schema version` mismatch | Align `wasm-bindgen` dep + CLI pins (`Cargo.toml`, `mise.toml`, CI, `netlify:build`) — L-005. |
| Guard Rails green but no Release appears | Check `gh release list` — git tags alone are not GitHub Releases (L-004). |
| Recovery dispatch on an existing tag fails immutability/asset checks | Deterministic preflight failures are not recoverable: land a forward fix and release the next version. |
| A PR will not merge despite green CI | Run `npm run gate:pr` — see the merge contract in `agents-docs/harness.md` (L-008). Unresolved threads block server-side. |
| `CI Success` red with "cancelled" | A concurrent push superseded the run; wait for the fresh run. It is deliberately **not** treated as green. |
