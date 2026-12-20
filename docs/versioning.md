# Versioning

`rust-ascii-canvas` uses a single-version flow: one `VERSION` file is the source
of truth, and every release tag is `v` plus that version. The version is
propagated to all pin files by `scripts/propagate-version.sh`.

## Artifacts and version sources

| Artifact | Consumer | Version source | Version file |
| :--- | :--- | :--- | :--- |
| WASM binary | end users, CI pipelines | git tag `vX.Y.Z` | `VERSION`; propagated to `Cargo.toml`, `package.json`, `web/package.json` |
| Root npm package | web tooling | `package.json` `version` | propagated from `VERSION` |
| Web package | web application | `web/package.json` `version` | propagated from `VERSION` |

Every version is a plain `MAJOR.MINOR.PATCH` semver — the same shape the release
pipeline accepts for the tag.

## The version string

The VERSION file records the version as `MAJOR.MINOR.PATCH`; releases are tagged
`vMAJOR.MINOR.PATCH`. One `v` is enough to break a pin check that compares the
two strings directly, so scripts publish both spellings and state which is
which:

- `VERSION` file: the bare semver (`0.1.5`).
- Git tag: the release form (`v0.1.5`).
- `Cargo.toml` `[package].version`: the bare semver.
- `package.json` and `web/package.json` `version`: the bare semver.

**Normalization rule:** the tag is the version prefixed with `v`, always and
only. A check that compares against a published tag uses the tag form; a check
that compares against a manifest version field uses the bare form.

## Version pins

Four files must always agree, enforced by `scripts/propagate-version.sh --check`
in CI and in the release preflight:

- `VERSION` — the single source of truth;
- `Cargo.toml` `[package].version`;
- `package.json` `version`;
- `web/package.json` `version`.

Run `./scripts/propagate-version.sh` (without `--check`) to write the VERSION
value into all three pin files.

## Bump rules

The next version is derived from the conventional commits since the last release
tag by `scripts/release-derive.sh next`:

| Change | Bump |
| --- | --- |
| `!` subject or `BREAKING CHANGE:` footer | major at >= 1.0, minor at 0.x |
| `feat` | minor |
| `fix`, `perf` | patch |
| non-conventional subject | patch |
| docs, chore, test, refactor, ci, build, style, revert | nothing on its own |
| merge commit | nothing (read with `--no-merges`) |
| rename of a shipped surface without `Rename-Confirmed:` trailer | `held-rename` (no version proposed until confirmed) |
| rename of a shipped surface with `Rename-Confirmed:` trailer | breaking → major at >= 1.0, minor at 0.x |
| internal rename (tests, docs, scripts, *.md) | nothing on its own |

Pre-1.0, the minor is the major bump — the same convention the release
derivation applies. The move from `0.0.x` to `0.1.0` is a deliberate decision,
as is the declaration of a stable public API at `1.0.0`.

## Relationship to the release flow

`scripts/release-derive.sh` derives and applies the version (`next` proposes,
`eligible` applies the batch threshold, `prepare` writes it to VERSION and
propagates); `release.yml` tags it after strict preflight and the WASM build.
The release workflow requires the tag to match the VERSION file. The release
notes carry an `## Artifacts` table listing every versioned artifact, so a
release body shows exactly which versions ship with a given tag.

See the [Consumer Impact Matrix](releasing.md) for how release notes report
changes and required upgrade steps per consumer group (`wasm`, `web`, `npm`,
`docs`).
