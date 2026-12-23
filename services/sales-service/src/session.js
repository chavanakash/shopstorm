// Signed session tokens (JWT, HS256). Every service that needs to know who is
// calling checks the same signature with the shared AUTH_KEY.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const SESSION_SECONDS = 7 * 24 * 3600;
const HEADER = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
const mac = (data, key) => createHmac('sha256', key).update(data).digest();

export function sign({ id, name, role }, key, now = Date.now()) {
  const payload = { sub: id, name, role, exp: Math.floor(now / 1000) + SESSION_SECONDS };
  const data = `${HEADER}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
  return `${data}.${mac(data, key).toString('base64url')}`;
}

/** Returns { id, name, role }, or null if the token is missing, forged or expired. */
export function verify(token, key, now = Date.now()) {
  const [header, body, signature, extra] = String(token ?? '').split('.');
  if (!signature || extra !== undefined) return null;
  const given = Buffer.from(signature, 'base64url');
  const expected = mac(`${header}.${body}`, key);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { sub, name, role, exp } = JSON.parse(Buffer.from(body, 'base64url'));
  return exp * 1000 > now ? { id: sub, name, role } : null;
}

export function readCookie(header, name = 'session') {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

export function requireKey() {
  const key = process.env.AUTH_KEY;
  if (!key) throw new Error('AUTH_KEY is not set');
  return key;
}
