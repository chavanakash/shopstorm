import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanName, parseId } from '../src/validate.js';

test('cleanName trims and bounds names', () => {
  assert.equal(cleanName('  Ada '), 'Ada');
  for (const bad of ['', '   ', 'x'.repeat(81), 5, undefined]) assert.equal(cleanName(bad), null);
});

test('parseId accepts positive integers only', () => {
  assert.equal(parseId('7'), 7);
  assert.equal(parseId('0'), null);
});
