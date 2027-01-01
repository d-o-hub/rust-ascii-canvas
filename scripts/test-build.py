#!/usr/bin/env python3
"""Offline WASM freshness and nonzero test-execution fixtures."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent


class BuildEvidence(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        shutil.copytree(ROOT / 'scripts', self.root / 'scripts', ignore=shutil.ignore_patterns('__pycache__'))
        for name in ('src', 'web/pkg', '.cargo', 'bin'):
            (self.root / name).mkdir(parents=True)
        for name in ('Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'mise.toml',
                     'package.json', 'pnpm-lock.yaml', '.cargo/config.toml', 'src/lib.rs'):
            (self.root / name).write_text('fixture\n')
        for name in ('ascii_canvas.js', 'ascii_canvas.d.ts', 'ascii_canvas_bg.wasm.d.ts'):
            (self.root / 'web/pkg' / name).write_text('generated fixture\n')
        (self.root / 'web/pkg/ascii_canvas_bg.wasm').write_bytes(b'\0asm\1\0\0\0')

    def freshness(self, mode):
        # Literal command lists keep these fixtures free of shell/PATH taint;
        # the temp repo is selected via cwd only.
        if mode == 'print':
            return subprocess.run(['python3', 'scripts/wasm-freshness.py', '--print'],
                                  cwd=self.root, text=True, capture_output=True)
        if mode == 'ensure':
            return subprocess.run(['python3', 'scripts/wasm-freshness.py', '--ensure'],
                                  cwd=self.root, text=True, capture_output=True)
        return subprocess.run(['python3', 'scripts/wasm-freshness.py', '--check'],
                              cwd=self.root, text=True, capture_output=True)

    def stamp(self):
        digest = self.freshness('print')
        self.assertEqual(digest.returncode, 0, digest.stderr)
        result = subprocess.run(['python3', 'scripts/wasm-freshness.py', '--record'],
                                cwd=self.root, text=True, capture_output=True,
                                input=digest.stdout)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_missing_stamp_rejected(self):
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def test_fresh_inputs_and_outputs(self):
        self.stamp()
        self.assertEqual(self.freshness('check').returncode, 0)

    def test_changed_input_is_stale(self):
        self.stamp()
        (self.root / 'src/lib.rs').write_text('changed API')
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def test_changed_output_is_stale(self):
        self.stamp()
        (self.root / 'web/pkg/ascii_canvas.d.ts').write_text('old output')
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def test_missing_output_is_stale(self):
        self.stamp()
        (self.root / 'web/pkg/ascii_canvas.js').unlink()
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def test_source_change_during_build_cannot_be_stamped(self):
        digest = self.freshness('print').stdout
        (self.root / 'src/lib.rs').write_text('changed during build')
        result = subprocess.run(['python3', 'scripts/wasm-freshness.py', '--record'],
                                cwd=self.root, text=True, capture_output=True, input=digest)
        self.assertNotEqual(result.returncode, 0)

    def test_ensure_rebuilds_stale_inputs(self):
        (self.root / 'scripts/build-wasm.sh').write_text('''#!/bin/sh
set -e
echo rebuilt > build-called
digest=$(python3 scripts/wasm-freshness.py --print)
printf '%s\\n' "$digest" | python3 scripts/wasm-freshness.py --record
''')
        self.stamp()
        (self.root / 'src/lib.rs').write_text('changed API')
        result = self.freshness('ensure')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue((self.root / 'build-called').exists())
        self.assertEqual(self.freshness('check').returncode, 0)

    def test_ensure_propagates_build_failure(self):
        (self.root / 'scripts/build-wasm.sh').write_text('#!/bin/sh\nexit 42\n')
        self.assertNotEqual(self.freshness('ensure').returncode, 0)
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def test_invalid_stamp_is_stale(self):
        (self.root / 'web/pkg/.build-fingerprint.json').write_text('{}')
        self.assertNotEqual(self.freshness('check').returncode, 0)

    def wasm(self, output, status=0, runner='1.2.3'):
        (self.root / 'Cargo.lock').write_text('name = "wasm-bindgen"\nversion = "1.2.3"\n')
        if runner:
            fake = self.root / 'bin/wasm-bindgen-test-runner'
            fake.write_text(f'#!/bin/sh\necho "wasm-bindgen-test-runner {runner}"\n')
            fake.chmod(0o755)
        cargo = self.root / 'bin/cargo'
        cargo.write_text(f'#!/bin/sh\necho "$*" >> "{self.root / "cargo-calls"}"\nprintf "%s\\n" "{output}"\nexit {status}\n')
        cargo.chmod(0o755)
        return subprocess.run(['bash', 'scripts/test-wasm.sh'], cwd=self.root,
                              env=dict(os.environ, PATH=f'{self.root / "bin"}:/usr/bin:/bin'),
                              text=True, capture_output=True)

    def test_zero_wasm_execution_is_not_success(self):
        self.assertNotEqual(self.wasm('test result: ok. 0 passed; 0 failed; 0 ignored;').returncode, 0)

    def test_positive_wasm_execution(self):
        self.assertEqual(self.wasm('test result: ok. 11 passed; 0 failed; 0 ignored;').returncode, 0)

    def test_both_wasm_targets_are_executed(self):
        self.assertEqual(self.wasm('test result: ok. 11 passed; 0 failed; 0 ignored;').returncode, 0)
        calls = (self.root / 'cargo-calls').read_text()
        self.assertIn('--lib', calls)
        self.assertIn('--test wasm_tests', calls)
        self.assertTrue(all('--locked' in line for line in calls.splitlines()))

    def test_missing_or_skewed_runner_fails_before_cargo(self):
        for runner in (None, '1.2.4'):
            (self.root / 'bin/wasm-bindgen-test-runner').unlink(missing_ok=True)
            result = self.wasm('test result: ok. 11 passed; 0 failed;', runner=runner)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('does not match Cargo.lock', result.stderr)
            self.assertFalse((self.root / 'cargo-calls').exists())

    def test_wasm_workflows_provision_the_pinned_runner(self):
        for name in ('ci.yml', 'verify.yml', 'release.yml'):
            text = (ROOT / '.github/workflows' / name).read_text()
            before = text.split('bash scripts/test-wasm.sh')[0]
            job = re.split(r'^  [a-z][a-z0-9-]*:\n', before, flags=re.M)[-1]
            self.assertIn('uses: jdx/mise-action@', job, name)

    def test_wasm_failure_is_propagated(self):
        self.assertNotEqual(self.wasm('test result: ok. 11 passed; 0 failed;', 1).returncode, 0)


if __name__ == '__main__':
    unittest.main()
