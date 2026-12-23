// Slows down password guessing: a few failures per email, then a pause.
// Counts are kept per pod, which is enough for this demo.
export class FailureLimiter {
  constructor(max = 10, windowMs = 15 * 60_000) {
    Object.assign(this, { max, windowMs, failures: new Map() });
  }

  blocked(key, now = Date.now()) {
    const f = this.failures.get(key);
    if (f && now >= f.until) this.failures.delete(key);
    return Boolean(f && now < f.until && f.count >= this.max);
  }

  fail(key, now = Date.now()) {
    if (this.failures.size >= 10_000) this.failures.clear(); // bounded memory
    const f = this.failures.get(key);
    if (f && now < f.until) f.count += 1;
    else this.failures.set(key, { count: 1, until: now + this.windowMs });
  }

  clear(key) { this.failures.delete(key); }
}
