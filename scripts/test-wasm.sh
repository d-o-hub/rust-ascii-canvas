#!/usr/bin/env bash
# These suites are CPU/JS interop only, not DOM. Playwright owns browser evidence.
# Check each target separately: a native zero-test run cannot masquerade as it.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
# The runner must match the wasm-bindgen crate in Cargo.lock; fail before
# compiling when it is absent or skewed.
expected="$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/version = |"/, ""); print; exit }' Cargo.lock)"
actual="$(wasm-bindgen-test-runner --version 2>/dev/null | awk '{ print $2 }' || true)"
if [[ -z "$expected" || "$actual" != "$expected" ]]; then
  echo "[FAIL] wasm-bindgen-test-runner '${actual:-not on PATH}' does not match Cargo.lock wasm-bindgen '${expected:-unknown}'." >&2
  echo 'FIX: run "mise install" so the wasm-bindgen-cli pin in mise.toml is on PATH.' >&2
  exit 1
fi
run_suite() {
  WASM_BINDGEN_TEST_ONLY_NODE=1 cargo test --locked "$@" \
    --target wasm32-unknown-unknown 2>&1 | tee "$log"
  if ! grep -Eq 'test result: ok\. [1-9][0-9]* passed; 0 failed;' "$log"; then
    echo "[FAIL] WASM suite $* did not execute any passing tests." >&2
    echo 'FIX: restore test registration/annotations and the Node wasm-bindgen-test-runner.' >&2
    exit 1
  fi
}
run_suite --lib
run_suite --test wasm_tests
