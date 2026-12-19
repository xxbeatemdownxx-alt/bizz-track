// Dates are local calendar dates stored as "YYYY-MM-DD". Parse them without time zones.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split('-').map((x) => parseInt(x, 10));
  return { y, m, d };
}

function toUtc(ymd: string): Date {
  const { y, m, d } = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d));
}

export function toYmd(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function todayYmd(): string {
  return toYmd(new Date());
}

/** "2026-12-15" -> "Tue, Dec 15, 2026" */
export function lineTitle(ymd: string): string {
  const dt = toUtc(ymd);
  return `${DAYS[dt.getUTCDay()]}, ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCDate()}, ${dt.getUTCFullYear()}`;
}

/** "2026-12-19" -> "12/19/2026" */
export function invoiceDate(ymd: string): string {
  const { y, m, d } = parseYmd(ymd);
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}/${y}`;
}

export function dayOfWeekShort(ymd: string): string {
  return DAYS[toUtc(ymd).getUTCDay()];
}

export function monthShort(ymd: string): string {
  return MONTHS[parseYmd(ymd).m - 1];
}

export function addDays(ymd: string, n: number): string {
  const dt = toUtc(ymd);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** Monday of the week containing ymd. */
export function weekStart(ymd: string): string {
  const dow = toUtc(ymd).getUTCDay(); // 0 = Sun
  return addDays(ymd, -((dow + 6) % 7));
}

/** "Dec 14 – Dec 20, 2026" */
export function weekLabel(startYmd: string): string {
  const end = addDays(startYmd, 6);
  const a = parseYmd(startYmd);
  const b = parseYmd(end);
  return `${MONTHS[a.m - 1]} ${a.d} – ${MONTHS[b.m - 1]} ${b.d}, ${b.y}`;
}
