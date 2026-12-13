#!/usr/bin/env node
// Retained negative fixtures for scripts/check-eslint-parity.mjs.
//
// The mutation that matters is "a documented rule disappeared from a config".
// A green checker is not evidence until it has failed once, so each case below
// deletes or downgrades one rule and asserts the checker names the workspace
// and the rule. The documented list is pinned here on purpose: deleting an id
// from the checker's list must fail a retained check too (L-018).
import assert from 'node:assert/strict';
import test from 'node:test';

import { DOCUMENTED, check, severityOf } from './check-eslint-parity.mjs';

const EXPECTED_IDS = [
  '@typescript-eslint/no-confusing-void-expression',
  'no-inner-declarations',
  'security/detect-object-injection',
  'security/detect-unsafe-regex',
];

function config() {
  return {
    rules: {
      'no-inner-declarations': [2, 'functions', { blockScopedFunctions: 'disallow' }],
      'security/detect-object-injection': [2],
      'security/detect-unsafe-regex': [2],
      '@typescript-eslint/no-confusing-void-expression': [2],
    },
  };
}

function configs() {
  return [
    { workspace: 'root', config: config() },
    { workspace: 'web', config: config() },
  ];
}

test('the documented list stays the four Codacy-enforced ids', () => {
  assert.deepEqual(DOCUMENTED.map(({ id }) => id).sort(), EXPECTED_IDS);
  for (const entry of DOCUMENTED) {
    assert.ok(entry.source.trim().length > 0, `${entry.id} needs a documented source`);
  }
});

test('the real parity claim passes', () => {
  assert.deepEqual(check(configs()), []);
});

for (const workspace of ['root', 'web']) {
  test(`a removed rule fails in ${workspace}`, () => {
    const cases = configs();
    const target = cases.find((entry) => entry.workspace === workspace);
    assert.ok(target, `missing ${workspace} fixture`);
    delete target.config.rules['security/detect-object-injection'];
    const failures = check(cases);
    assert.equal(failures.length, 1);
    assert.ok(failures[0].startsWith(`${workspace}: security/detect-object-injection`));
  });
}

test('a downgraded rule fails', () => {
  const cases = configs();
  cases[1].config.rules['@typescript-eslint/no-confusing-void-expression'] = ['warn'];
  const failures = check(cases);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /^web: @typescript-eslint\/no-confusing-void-expression is warn, expected error$/);
});

test('no-inner-declarations must keep the Codacy-firing options', () => {
  const cases = configs();
  cases[0].config.rules['no-inner-declarations'] = ['error', 'functions'];
  const failures = check(cases);
  assert.equal(failures.length, 1);
  assert.match(failures[0], /^root: no-inner-declarations options/);
});

test('both configs are checked, not only the first', () => {
  const cases = configs();
  cases[0].config.rules['security/detect-unsafe-regex'] = 0;
  cases[1].config.rules['security/detect-unsafe-regex'] = 0;
  const failures = check(cases);
  assert.equal(failures.length, 2);
  assert.deepEqual(failures.map((failure) => failure.split(':')[0]), ['root', 'web']);
});

test('an empty documented list fails closed', () => {
  assert.deepEqual(check(configs(), []), ['the documented rule list is empty']);
});

test('severityOf reads numeric and string severities', () => {
  assert.equal(severityOf(2), 2);
  assert.equal(severityOf('error'), 2);
  assert.equal(severityOf([1]), 1);
  assert.equal(severityOf('warn'), 1);
  assert.equal(severityOf(0), 0);
  assert.equal(severityOf('off'), 0);
  assert.equal(severityOf(undefined), 0);
});
