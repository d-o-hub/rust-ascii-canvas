## Summary

Describe the change in one sentence, then explain why it is needed.

## Issue link

Manual PRs must reference a triaged issue (see CONTRIBUTING.md). Use a trailer
in the PR body:

- `Closes #<n>` — this PR fully implements the issue and will close it on merge.
- `Refs #<n>` — this PR partially addresses the issue; the remaining step is
  tracked in the issue.

## Consumer impact

List any required upgrade steps. Add one line per action as
`Consumer-Impact: <group> | <action>`. Groups are `wasm`, `web`, `npm`, and
`docs`. For example, use
`Consumer-Impact: wasm | Rebuild the WASM package with wasm-pack`.

## Verification

List the evidence that your change passes the project sensors:

- [ ] `cargo fmt --all -- --check` is clean.
- [ ] `cargo clippy --locked --workspace --all-targets --all-features -- -D warnings` is clean.
- [ ] `cargo test --locked --all` passes.
- [ ] `bash scripts/test-wasm.sh` passes.
- [ ] `bash scripts/propagate-version.sh --check` passes (version pins agree).
- [ ] Full CI (`verify.yml`) is green on the pushed branch.
- [ ] Commit messages pass commitlint (Conventional Commits, lowercase subjects).

## Checklist

- [ ] Branch name follows the documented convention (`feat/`, `fix/`,
      `chore/`, `docs/`, or `issue-<n>-<slug>` / `task-<n>-<slug>`).
- [ ] No secrets, tokens, or machine-local paths are in the diff or body.
- [ ] If this PR changes VERSION, all pins (Cargo.toml, package.json,
      web/package.json) are propagated with `./scripts/propagate-version.sh`.
