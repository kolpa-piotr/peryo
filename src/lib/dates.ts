/**
 * Calendar dates as local "YYYY-MM-DD" strings.
 * All arithmetic goes through UTC midnight so daylight-saving changes never shift a day.
 */
export type ISODate = string;

const DAY_MS = 86_400_000;

function toUTC(d: ISODate): number {
  const [y, m, day] = d.split('-').map(Number);
  return Date.UTC(y, m - 1, day);
}

function fromUTC(ms: number): ISODate {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function today(now: Date = new Date()): ISODate {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(d: ISODate, n: number): ISODate {
  return fromUTC(toUTC(d) + Math.round(n) * DAY_MS);
}

/** b − a in whole days */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / DAY_MS);
}

export function isValidISODate(d: unknown): d is ISODate {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return fromUTC(toUTC(d)) === d;
}

/** Monday-first weekday index 0..6 */
export function weekdayMon(d: ISODate): number {
  return (new Date(toUTC(d)).getUTCDay() + 6) % 7;
}

export function startOfMonth(d: ISODate): ISODate {
  return d.slice(0, 8) + '01';
}

export function addMonths(d: ISODate, n: number): ISODate {
  const [y, m] = d.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-01`;
}

export function daysInMonth(d: ISODate): number {
  return diffDays(startOfMonth(d), addMonths(d, 1));
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "6 Dec" */
export function fmtShort(d: ISODate): string {
  const [, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1]}`;
}

/** "Sun 6 Dec" */
export function fmtDay(d: ISODate): string {
  return `${WEEKDAYS[weekdayMon(d)]} ${fmtShort(d)}`;
}

/** "December 2026" */
export function fmtMonth(d: ISODate): string {
  const [y, m] = d.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** "6–9 Dec" or "29 Dec – 2 Jan" */
export function fmtRange(a: ISODate, b: ISODate): string {
  if (a === b) return fmtShort(a);
  if (a.slice(0, 7) === b.slice(0, 7)) return `${Number(a.slice(8))}–${fmtShort(b)}`;
  return `${fmtShort(a)} – ${fmtShort(b)}`;
}

export const WEEKDAY_LABELS = WEEKDAYS;
