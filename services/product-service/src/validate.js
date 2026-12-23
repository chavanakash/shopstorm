export function parseId(value) {
  return /^[1-9]\d{0,8}$/.test(String(value)) ? Number(value) : null;
}

