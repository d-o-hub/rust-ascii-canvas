#!/usr/bin/env bash
# Offline fixtures for pinned do-harness discovery and fallback diagnostics.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fail() {
  echo "[FAIL] $1" >&2
  exit 1
}

contains() {
  local haystack="$1" needle="$2"
  [[ "$haystack" == *"$needle"* ]] || fail "expected output to contain: $needle"
}

FAKE="$TMP/fake-do-harness"
LOG="$TMP/invoked"
cat > "$FAKE" <<'EOF'
#!/usr/bin/env bash
printf 'argc=%s\n' "$#" > "$DO_HARNESS_TEST_LOG"
printf '%s\n' "$@" >> "$DO_HARNESS_TEST_LOG"
case "$1" in
  version) printf '{"version":"%s"}\n' "${FAKE_VERSION:-0.5.0}" ;;
  list) printf '%s\n' "${FAKE_SETS:-[\"feedback\",\"verification\",\"release\"]}" ;;
  *) exit 2 ;;
esac
EOF
chmod +x "$FAKE"

output="$(DO_HARNESS_BIN="$FAKE" DO_HARNESS_TEST_LOG="$LOG" \
  bash "$ROOT/scripts/do-harness.sh" list --sets --format json)"
contains "$output" 'feedback'
[[ "$(cat "$LOG")" == $'argc=4\nlist\n--sets\n--format\njson' ]] || \
  fail "resolver did not forward arguments"

set +e
output="$(DO_HARNESS_BIN="$FAKE" DO_HARNESS_TEST_LOG="$LOG" FAKE_VERSION=0.4.0 \
  bash "$ROOT/scripts/do-harness.sh" list --sets --format json 2>&1)"
status=$?
set -e
[[ "$status" -eq 127 ]] || fail "version mismatch returned $status"
contains "$output" "version mismatch"

set +e
output="$(DO_HARNESS_BIN="$TMP/missing" bash "$ROOT/scripts/do-harness.sh" \
  list --sets --format json 2>&1)"
status=$?
set -e
[[ "$status" -eq 127 ]] || fail "missing binary returned $status"
contains "$output" "not executable"

output="$(DO_HARNESS_BIN="$FAKE" DO_HARNESS_TEST_LOG="$LOG" \
  bash "$ROOT/scripts/check-do-harness.sh")"
contains "$output" "signal sets"

set +e
output="$(DO_HARNESS_BIN="$FAKE" DO_HARNESS_TEST_LOG="$LOG" \
  FAKE_SETS='["verification"]' bash "$ROOT/scripts/check-do-harness.sh" 2>&1)"
status=$?
set -e
[[ "$status" -ne 0 ]] || fail "missing signal set passed"
contains "$output" "signal-set mismatch"

# shellcheck disable=SC2016 # $VERSION is a literal string in the installer, not expanded here
grep -Fq 'do-harness/v$VERSION/scripts/install.sh' "$ROOT/scripts/install-do-harness.sh" || \
  fail "installer is not pinned to the release tag"
if grep -Fq 'do-harness/main/scripts/install.sh' "$ROOT/scripts/install-do-harness.sh"; then
  fail "installer uses moving main branch"
fi

# A resolved binary path that contains spaces must stay one argument (#344).
SPACED_DIR="$TMP/tool dir"
mkdir -p "$SPACED_DIR"
cp "$FAKE" "$SPACED_DIR/do-harness"
SPACED_BIN="$SPACED_DIR/do-harness"

output="$(DO_HARNESS_BIN="$SPACED_BIN" DO_HARNESS_TEST_LOG="$LOG" \
  bash "$ROOT/scripts/do-harness.sh" list --sets --format json "two words")"
contains "$output" 'feedback'
grep -qx 'argc=5' "$LOG" || fail "spaced-path resolver split a forwarded argument"
[[ "$(tail -n 1 "$LOG")" == "two words" ]] || \
  fail "spaced argument was altered: $(tail -n 1 "$LOG")"

output="$(PATH="$SPACED_DIR:$PATH" DO_HARNESS_TEST_LOG="$LOG" \
  bash "$ROOT/scripts/do-harness.sh" list --sets --format json)"
contains "$output" 'feedback'

set +e
output="$(DO_HARNESS_BIN="$SPACED_BIN" DO_HARNESS_TEST_LOG="$LOG" FAKE_VERSION=0.4.0 \
  bash "$ROOT/scripts/do-harness.sh" list --sets --format json 2>&1)"
status=$?
set -e
[[ "$status" -eq 127 ]] || fail "spaced-path version mismatch returned $status"
contains "$output" "version mismatch"

# The installer's already-installed check must also survive a spaced directory.
INSTALL_DIR="$TMP/install dir"
mkdir -p "$INSTALL_DIR" "$TMP/curl-stub"
cp "$FAKE" "$INSTALL_DIR/do-harness"
printf '#!/usr/bin/env bash\nexit 1\n' > "$TMP/curl-stub/curl"
chmod +x "$TMP/curl-stub/curl"
set +e
output="$(PATH="$TMP/curl-stub:$PATH" DO_HARNESS_INSTALL_DIR="$INSTALL_DIR" \
  DO_HARNESS_TEST_LOG="$LOG" bash "$ROOT/scripts/install-do-harness.sh" 2>&1)"
status=$?
set -e
[[ "$status" -eq 0 ]] || fail "installer skipped the existing spaced binary (exit $status)"
contains "$output" "already installed"
contains "$output" "$INSTALL_DIR/do-harness"

set +e
output="$(DO_HARNESS_BIN="$TMP/missing" DO_HARNESS_NO_FALLBACK=1 \
  bash "$ROOT/scripts/quality-gates.sh" --fast 2>&1)"
status=$?
set -e
[[ "$status" -eq 127 ]] || fail "fail-closed fallback returned $status"
contains "$output" "fallback is disabled"

echo "[PASS] do-harness resolver, contract, installer, and fallback fixtures"
