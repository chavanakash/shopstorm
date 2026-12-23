export function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name.length >= 1 && name.length <= 80 ? name : null;
}

export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function passwordProblem(value) {
  if (typeof value !== 'string' || value.length < 8) return 'Use a password of at least 8 characters.';
  return value.length > 200 ? 'Use a password of at most 200 characters.' : null;
}
