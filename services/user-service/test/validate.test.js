import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEmail, cleanName, passwordProblem } from '../src/validate.js';

test('cleanName trims and bounds names', () => {
  assert.equal(cleanName('  Ada '), 'Ada');
  for (const bad of ['', '   ', 'x'.repeat(81), 5, undefined]) assert.equal(cleanName(bad), null);
});

test('cleanEmail normalises addresses', () => {
  assert.equal(cleanEmail(' Ada@Example.COM '), 'ada@example.com');
  for (const bad of ['ada', 'a@b', 'a b@c.de', '', null]) assert.equal(cleanEmail(bad), null);
});

test('passwords need 8 to 200 characters', () => {
  assert.equal(passwordProblem('12345678'), null);
  for (const bad of ['1234567', 'x'.repeat(201), undefined]) assert.ok(passwordProblem(bad));
});
