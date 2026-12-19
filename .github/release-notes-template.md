`ascii-canvas` is a fast ASCII diagram editor compiled to WebAssembly. It renders
editable ASCII art on an HTML canvas with Rust compiled to WASM for near-native
performance in the browser.

`{{VERSION}}` ships the optimized WASM binary as a GitHub Release asset. Every
command below is pinned to `{{TAG}}`.

## Breaking changes

None. Upgrading from the previous release needs no source or configuration
change.

<!-- Replace this section with the migration steps when that is not true; a
release that breaks a workspace contract says so here, not in the changelog. -->

## Install

```bash
# Download the prebuilt WASM binary from this release
gh release download {{TAG}} --repo d-o-hub/rust-ascii-canvas

# Or build from source
cargo install wasm-pack --version 0.13.1 --locked
wasm-pack build --release --target web --out-dir web/pkg
```

The release asset `ascii-canvas-{{VERSION}}.wasm` is the optimized WASM binary,
compiled with `wasm-opt -Oz` for minimal size.

## Verify the download

```bash
gh release download {{TAG}} --repo d-o-hub/rust-ascii-canvas
sha256sum -c checksums.txt                              # is the download intact?

gh release verify {{TAG}} --repo d-o-hub/rust-ascii-canvas     # is the release immutable?
gh attestation verify ascii-canvas-{{VERSION}}.wasm --repo d-o-hub/rust-ascii-canvas
```

`checksums.txt` covers every asset in this release and detects a corrupt or
truncated download. `gh release verify` checks the attestation GitHub mints for
an immutable release. `gh attestation verify` checks the build provenance of the
file itself — the workflow, ref, and commit that produced it.

## Requirements

- A WebAssembly-capable browser (all modern browsers).
- Building from source: Rust (see `rust-toolchain.toml`), `wasm-pack` 0.13.1,
  and `binaryen` (for `wasm-opt`).
- Web development: Node 22 and pnpm 10.

## Known limitations

- The WASM binary is published as a GitHub Release asset only; it is not
  published to npm or crates.io as a standalone package.
- The web application deploys to Netlify on merge to `main`.
