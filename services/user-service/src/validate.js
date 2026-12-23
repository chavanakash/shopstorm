export function parseId(value) {
  return /^[1-9]\d{0,8}$/.test(String(value)) ? Number(value) : null;
}

export function cleanName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name.length > 0 && name.length <= 80 ? name : null;
}
