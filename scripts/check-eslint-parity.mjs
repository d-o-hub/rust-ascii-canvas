#!/usr/bin/env node
// Retained guard for rule-family parity (harness L-017, L-018).
//
// Codacy enforces ESLint rules that this repository cannot configure away
// (Codacy's Default coding standard). Both local configs enable them, but until
// this check existed nothing failed when a later edit deleted one: the parity
// itself had no guard, so the next pushed head was the first observer (L-018).
//
// The check reads the EFFECTIVE config for one probe file per workspace with
// `eslint --print-config`. That is deliberately stronger than grepping the
// config source: a rule that is configured only for a glob that matches no
// file, or is set to "warn", does not count as enabled.
//
// This is a list check, not a behaviour check. It notices that a config lost a
// documented rule; proving the rule still fires stays a manual mutation test.
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Single source of truth for "documented Codacy-enforced". Add a rule here only
// when Codacy's Default coding standard enforces it and ADR-045 / harness L-017
// records the requirement. `source` says why the id is in the list.
export const DOCUMENTED = [
  { id: 'no-inner-declarations', source: 'Codacy ESLint 8 recommended set, block-level functions (#233)' },
  { id: 'security/detect-object-injection', source: 'Codacy Default coding standard (L-017)' },
  { id: 'security/detect-unsafe-regex', source: 'Codacy Default coding standard (L-017)' },
  { id: '@typescript-eslint/no-confusing-void-expression', source: 'Codacy Default coding standard, pattern id 155121 (#250)' },
];

// One probe per workspace. The root config covers e2e/; web/ has its own config.
export const PROBES = [
  { workspace: 'root', cwd: ROOT, probe: 'e2e/helpers.ts' },
  { workspace: 'web', cwd: path.join(ROOT, 'web'), probe: 'layers.ts' },
];

export function severityOf(setting) {
  if (Array.isArray(setting)) return severityOf(setting[0]);
  if (setting === 'error' || setting === 2) return 2;
  if (setting === 'warn' || setting === 1) return 1;
  return 0;
}

function describe(setting) {
  if (setting === undefined) return 'not configured';
  const severity = severityOf(setting);
  if (severity === 2) return 'error';
  return severity === 1 ? 'warn' : 'off';
}

export function check(effectiveConfigs, documented = DOCUMENTED) {
  const failures = [];
  if (documented.length === 0) failures.push('the documented rule list is empty');
  for (const { workspace, config } of effectiveConfigs) {
    const rules = config?.rules ?? {};
    for (const { id } of documented) {
      if (!(id in rules)) {
        failures.push(`${workspace}: ${id} is not configured`);
      } else if (severityOf(rules[id]) !== 2) {
        failures.push(`${workspace}: ${id} is ${describe(rules[id])}, expected error`);
      }
    }
    // ESLint 10's recommended set resolves blockScopedFunctions to 'allow',
    // which looks like parity but never fires on the pattern Codacy flags.
    const inner = rules['no-inner-declarations'];
    if (inner !== undefined && severityOf(inner) === 2) {
      const [, scope, options] = Array.isArray(inner) ? inner : [];
      if (scope !== 'functions' || options?.blockScopedFunctions !== 'disallow') {
        failures.push(
          `${workspace}: no-inner-declarations options are ${JSON.stringify([scope, options])}, ` +
            "expected ['functions', {\"blockScopedFunctions\":\"disallow\"}]",
        );
      }
    }
  }
  return failures;
}

function loadEffectiveConfig({ workspace, cwd, probe }) {
  const binary = path.join(cwd, 'node_modules', '.bin', 'eslint');
  const result = spawnSync(binary, ['--print-config', probe], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${workspace}: cannot run ${binary}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(
      `${workspace}: eslint --print-config ${probe} exited ${result.status}: ${(result.stderr || '').trim()}`,
    );
  }
  try {
    return { workspace, config: JSON.parse(result.stdout) };
  } catch {
    throw new Error(`${workspace}: --print-config did not return JSON`);
  }
}

function main() {
  let effectiveConfigs;
  try {
    effectiveConfigs = PROBES.map(loadEffectiveConfig);
  } catch (error) {
    console.error(`[ERROR] ESLint rule-family parity cannot be verified: ${error.message}`);
    console.error(
      'FIX: install root and web dependencies (pnpm install --frozen-lockfile in both), ' +
        'or fix the config so the probe file still resolves.',
    );
    return 2;
  }
  const failures = check(effectiveConfigs);
  if (failures.length > 0) {
    console.error('[FAIL] ESLint rule-family parity:');
    for (const failure of failures) console.error(`  - ${failure}`);
    console.error(
      'FIX: re-enable each rule at "error" in both configs (root: eslint.config.mjs, ' +
        'web: web/eslint.config.js). Codacy enforces these ids through its Default coding ' +
        'standard; record any removal decision in ADR-045 first.',
    );
    return 1;
  }
  const probes = PROBES.map(({ workspace, probe }) => `${workspace}:${probe}`).join(', ');
  console.log(
    `[PASS] ESLint rule-family parity: ${DOCUMENTED.length} documented Codacy rule ids at error ` +
      `in both configs (${probes})`,
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
