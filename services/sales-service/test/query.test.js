import test from 'node:test';
import assert from 'node:assert/strict';
import { bucket, parseFilters, where } from '../src/query.js';

test('filters have defaults and refuse anything unknown', () => {
  assert.deepEqual(parseFilters({}), { days: 7, customers: 'all', tz: 'UTC' });
  assert.deepEqual(parseFilters({ days: 'all', customers: 'guests', tz: 'Asia/Kolkata' }), { days: null, customers: 'guests', tz: 'Asia/Kolkata' });
  for (const bad of [{ days: '2' }, { days: 'constructor' }, { customers: "x' OR 1=1" }, { tz: "UTC'; DROP TABLE orders" }]) {
    assert.equal(parseFilters(bad), null);
  }
});

test('conditions always use the time zone parameter', () => {
  assert.match(where('o', parseFilters({ days: '30' })), /interval '29 days'/);
  assert.match(where('o', parseFilters({ days: 'all' })), /\$1/);
});

test('bars are hours, days or months', () => {
  assert.deepEqual([bucket(1, 0), bucket(7, 3), bucket(null, 40), bucket(null, 200)], ['hour', 'day', 'day', 'month']);
});
