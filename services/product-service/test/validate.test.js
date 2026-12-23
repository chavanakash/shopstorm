import test from 'node:test';
import assert from 'node:assert/strict';
import { parseId } from '../src/validate.js';

test('parseId accepts positive integers only', () => {
  assert.equal(parseId('12'), 12);
  for (const bad of ['0', '-1', '1.5', 'abc', '1;drop', '']) assert.equal(parseId(bad), null);
});
