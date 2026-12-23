// Password hashing with scrypt. The parameters are stored with each hash, so
// they can be raised later without breaking existing accounts.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const N = 16384, R = 8, P = 5;
let queue = Promise.resolve();

// One hash at a time: each needs 16 MB, and the pod has a small memory limit.
function derive(password, salt, n, r, p) {
  const run = () => new Promise((resolve, reject) =>
    scrypt(password, salt, 32, { N: n, r, p }, (err, key) => (err ? reject(err) : resolve(key))));
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}

// Used when the email is unknown, so that both cases take equally long.
const UNKNOWN = ['scrypt', N, R, P, Buffer.alloc(16).toString('base64'), Buffer.alloc(32).toString('base64')].join('$');

export async function checkPassword(password, stored) {
  const [, n, r, p, salt, key] = (stored ?? UNKNOWN).split('$');
  const actual = await derive(password, Buffer.from(salt, 'base64'), Number(n), Number(r), Number(p));
  return timingSafeEqual(actual, Buffer.from(key, 'base64')) && Boolean(stored);
}
