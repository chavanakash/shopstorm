// Turns the page's filters into SQL conditions. Every value is checked against
// a fixed list or passed as a parameter; nothing from the request joins the SQL.
const DAYS = { 1: 1, 7: 7, 30: 30, all: null };
const CUSTOMERS = {
  all: 'TRUE',
  accounts: 'u.email IS NOT NULL',
  guests: 'u.email IS NULL',
};

export function parseFilters(q) {
  const days = String(q.days ?? '7'), customers = String(q.customers ?? 'all'), tz = String(q.tz ?? 'UTC');
  if (!Object.hasOwn(DAYS, days)) return null;
  if (!Object.hasOwn(CUSTOMERS, customers)) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { return null; }
  return { days: DAYS[days], customers, tz };
}

/** Conditions for a table alias `t` that has created_at and user_id, joined to users as `u`. */
export function where(t, f) {
  const parts = [CUSTOMERS[f.customers]];
  // $1 is the time zone, so that "today" starts at the owner's midnight.
  if (f.days) parts.push(`${t}.created_at >= (date_trunc('day', now() AT TIME ZONE $1) - interval '${f.days - 1} days') AT TIME ZONE $1`);
  else parts.push('$1::text IS NOT NULL');
  return parts.join(' AND ');
}

/** The width of one bar in the revenue chart. */
export const bucket = (days, spanDays) => (days === 1 ? 'hour' : spanDays > 92 ? 'month' : 'day');
