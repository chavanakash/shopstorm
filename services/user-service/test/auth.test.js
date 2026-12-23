import test from 'node:test';
import assert from 'node:assert/strict';
import { FailureLimiter } from '../src/limiter.js';
import { checkPassword, hashPassword } from '../src/password.js';
import { SESSION_SECONDS, readCookie, sign, verify } from '../src/session.js';

const user = { id: 7, name: 'Zoë', role: 'customer' };

test('a signed session is accepted until it expires', () => {
  const token = sign(user, 'key', 0);
  assert.deepEqual(verify(token, 'key', 0), user);
  assert.equal(verify(token, 'key', SESSION_SECONDS * 1000 + 1), null);
});

test('forged or broken sessions are refused', () => {
  const [header, , signature] = sign(user, 'key').split('.');
  const owner = Buffer.from('{"sub":1,"role":"owner","exp":9999999999}').toString('base64url');
  for (const bad of [`${header}.${owner}.${signature}`, `${header}.${owner}.`, sign(user, 'other'), 'x', '', undefined]) {
    assert.equal(verify(bad, 'key'), null);
  }
});

test('readCookie finds the session among other cookies', () => {
  assert.equal(readCookie('a=1; session=x.y.z; b=2'), 'x.y.z');
  assert.equal(readCookie('mysession=1'), null);
  assert.equal(readCookie(undefined), null);
});

test('passwords are hashed and checked', async () => {
  const stored = await hashPassword('correct horse');
  assert.ok(!stored.includes('correct'));
  assert.equal(await checkPassword('correct horse', stored), true);
  assert.equal(await checkPassword('wrong', stored), false);
  assert.equal(await checkPassword('anything', undefined), false);
});

test('repeated failures are blocked for a while', () => {
  const limiter = new FailureLimiter(2, 1000);
  limiter.fail('a', 0); assert.equal(limiter.blocked('a', 0), false);
  limiter.fail('a', 0); assert.equal(limiter.blocked('a', 0), true);
  assert.equal(limiter.blocked('b', 0), false);
  assert.equal(limiter.blocked('a', 1000), false);
});
