/**
 * Shared by the app and the Scriptable widget script (bundled into public/w/peryo-widget.js).
 * Pure JS only — Scriptable has no Web Crypto, TextEncoder or atob, so encoding is hand-written and the
 * cipher is TweetNaCl secretbox (XSalsa20-Poly1305).
 *
 * The blob holds anchor dates, never a finished "day 12", so the widget works out today itself and stays
 * right even when iOS refreshes it late. It never contains sex, notes, symptoms or health notes.
 */
import nacl from 'tweetnacl';

export interface WidgetBlob {
  v: 1;
  made: number;
  app: string; // the app's URL, opened when the widget is tapped
  paused?: boolean; // pregnant / postpartum: no cycle numbers
  lastStart?: string; // ISO date
  cycleLength: number;
  periodLength: number;
  nextStart?: string; // most likely
  rangeStart?: string; // the "heads-up" reminder fires the day before this
  checkIns: string[]; // dates (last few days) with a finished check-in
  missedLog?: boolean;
  news?: { id: string; at: number }; // newest AI line, for "Something new in Insights"
  remind: { checkIn: string | null; soon: boolean; missed: boolean; news: boolean };
  /** estimated egg release (not on hormonal contraception) — for the glance view and a heads-up the day before */
  egg?: string;
  /** "Get ready" advice, shown only inside Scriptable when she taps the widget (never on the home screen) */
  prep?: { title: string; when: string; ai?: string; items: string[] }[];
}

/* ── encoding (no TextEncoder / atob in Scriptable) ── */
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toB64(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8) | (u[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < u.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < u.length ? B64[n & 63] : '=');
  }
  return s;
}
export function fromB64(s: string): Uint8Array {
  const clean = s.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c = [0, 1, 2, 3].map((k) => (i + k < clean.length ? B64.indexOf(clean[i + k]) : -1));
    const n = (c[0] << 18) | (c[1] << 12) | ((c[2] < 0 ? 0 : c[2]) << 6) | (c[3] < 0 ? 0 : c[3]);
    out.push((n >> 16) & 255);
    if (c[2] >= 0) out.push((n >> 8) & 255);
    if (c[3] >= 0) out.push(n & 255);
  }
  return new Uint8Array(out);
}
export const toB64url = (u: Uint8Array) => toB64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function utf8(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else { out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); }
  }
  return new Uint8Array(out);
}
export function fromUtf8(u: Uint8Array): string {
  let s = '';
  for (let i = 0; i < u.length;) {
    const b = u[i];
    let c: number;
    if (b < 0x80) { c = b; i += 1; }
    else if (b < 0xe0) { c = ((b & 31) << 6) | (u[i + 1] & 63); i += 2; }
    else if (b < 0xf0) { c = ((b & 15) << 12) | ((u[i + 1] & 63) << 6) | (u[i + 2] & 63); i += 3; }
    else { c = ((b & 7) << 18) | ((u[i + 1] & 63) << 12) | ((u[i + 2] & 63) << 6) | (u[i + 3] & 63); i += 4; }
    s += String.fromCodePoint(c);
  }
  return s;
}

/** The widget's storage id: a one-way hash of its key, so the id reveals nothing. */
export function widgetId(key: Uint8Array): string {
  const h = nacl.hash(new Uint8Array([...utf8('peryo-widget-id|'), ...key]));
  let hex = '';
  for (let i = 0; i < 16; i++) hex += h[i].toString(16).padStart(2, '0');
  return hex;
}

/** "PERYOW1|<server>|<key>" — what she pastes into Scriptable once. */
export function widgetCode(server: string, key: Uint8Array): string {
  return `PERYOW1|${server}|${toB64url(key)}`;
}
export function parseWidgetCode(code: string): { server: string; key: Uint8Array } | null {
  const parts = code.trim().split('|');
  if (parts.length !== 3 || parts[0] !== 'PERYOW1' || !/^https:\/\/[^\s/]+$/.test(parts[1])) return null;
  const key = fromB64(parts[2]);
  return key.length === 32 ? { server: parts[1], key } : null;
}

export function sealWidget(blob: WidgetBlob, key: Uint8Array, nonce: Uint8Array): string {
  const box = nacl.secretbox(utf8(JSON.stringify(blob)), nonce, key);
  return toB64(new Uint8Array([...nonce, ...box]));
}
export function openWidget(sealed: string, key: Uint8Array): WidgetBlob | null {
  const all = fromB64(sealed);
  if (all.length < 24 + 16) return null;
  const plain = nacl.secretbox.open(all.subarray(24), all.subarray(0, 24), key);
  if (!plain) return null;
  try { return JSON.parse(fromUtf8(plain)) as WidgetBlob; } catch { return null; }
}

/* ── dates in local time (the phone's own calendar day) ── */
export const localISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const toDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const dayDiff = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);
export const plusDays = (iso: string, n: number) => { const d = toDate(iso); d.setDate(d.getDate() + n); return localISO(d); };

export interface WidgetView {
  ready: boolean;
  cycleDay?: number;
  daysToNext?: number; // ≤0 → "any day"
  checkedIn: boolean;
  /** next 14 days: likely bleeding days marked */
  strip: { date: string; mark: boolean; today: boolean }[];
  progress: number; // 0..1 through the cycle, for the lock-screen ring
  /** one bar per day of the current cycle: bleeding days dark, today tall */
  bars: { period: boolean; today: boolean }[];
}

function barsFor(cycleDay: number, length: number, periodLength: number): WidgetView['bars'] {
  const n = Math.max(length, cycleDay);
  return Array.from({ length: n }, (_, i) => ({ period: i < periodLength, today: i + 1 === cycleDay }));
}

export function view(b: WidgetBlob | null, today: string): WidgetView {
  const strip: WidgetView['strip'] = [];
  if (!b || b.paused || !b.lastStart) {
    for (let i = 0; i < 14; i++) strip.push({ date: plusDays(today, i), mark: false, today: i === 0 });
    return { ready: !!b, checkedIn: !!b?.checkIns.includes(today), strip, progress: 0, bars: [] };
  }
  const L = Math.max(10, Math.round(b.cycleLength));
  // Never invent a period she didn't log: if the expected day has passed, keep counting the cycle and say
  // "any day" until a real period is logged in the app.
  const start = b.lastStart;
  const next = b.nextStart ?? plusDays(start, L);
  const cycleDay = dayDiff(start, today) + 1;
  const daysToNext = dayDiff(today, next);
  const starts = [next, plusDays(next, L), plusDays(next, 2 * L)];
  for (let i = 0; i < 14; i++) {
    const d = plusDays(today, i);
    const mark = starts.some((s) => dayDiff(s, d) >= 0 && dayDiff(s, d) < b.periodLength) || (dayDiff(start, d) >= 0 && dayDiff(start, d) < b.periodLength);
    strip.push({ date: d, mark, today: i === 0 });
  }
  return { ready: true, cycleDay, daysToNext, checkedIn: b.checkIns.includes(today), strip, progress: Math.min(1, Math.max(0, (cycleDay - 1) / L)),
    bars: barsFor(cycleDay, L, b.periodLength) };
}

/* ── reminders: neutral words only, the next 7 days ── */
export interface Reminder { id: string; title: string; at: Date }
export const REMINDER_TEXT = {
  checkIn: 'Time to check in',
  soon: 'Heads-up from Peryo',
  missed: 'Quick question for you',
  news: 'Something new in Insights',
};

export function plan(b: WidgetBlob | null, now: Date, lastNewsId?: string): Reminder[] {
  if (!b) return [];
  const out: Reminder[] = [];
  const today = localISO(now);
  const at = (iso: string, hhmm: string) => { const d = toDate(iso); const [h, m] = hhmm.split(':').map(Number); d.setHours(h, m, 0, 0); return d; };
  if (b.remind.checkIn && /^\d{1,2}:\d{2}$/.test(b.remind.checkIn)) {
    for (let i = 0; i < 7; i++) {
      const d = plusDays(today, i);
      if (b.checkIns.includes(d)) continue;
      const when = at(d, b.remind.checkIn);
      if (when > now) out.push({ id: `peryo-checkin-${d}`, title: REMINDER_TEXT.checkIn, at: when });
    }
  }
  if (b.remind.soon && !b.paused && b.rangeStart) {
    const d = plusDays(b.rangeStart, -1);
    const when = at(d, '09:00');
    if (when > now && dayDiff(today, d) <= 7) out.push({ id: `peryo-soon-${d}`, title: REMINDER_TEXT.soon, at: when });
  }
  if (b.remind.soon && !b.paused && b.egg) {
    const d = plusDays(b.egg, -2); // the day before the possibly uncomfortable days start
    const when = at(d, '09:00');
    if (when > now && dayDiff(today, d) <= 7) out.push({ id: `peryo-egg-${d}`, title: REMINDER_TEXT.soon, at: when });
  }
  if (b.remind.missed && b.missedLog) {
    let when = at(today, '10:00');
    if (when <= now) when = at(plusDays(today, 1), '10:00');
    out.push({ id: `peryo-missed-${localISO(when)}`, title: REMINDER_TEXT.missed, at: when });
  }
  if (b.remind.news && b.news && b.news.id !== lastNewsId && now.getTime() - b.news.at < 3 * 86_400_000) {
    out.push({ id: `peryo-news-${b.news.id}`, title: REMINDER_TEXT.news, at: new Date(now.getTime() + 60_000) });
  }
  return out.sort((a, b2) => a.at.getTime() - b2.at.getTime());
}

/** Words for the widget faces — neutral by design (no "period", "ovulation", "pregnant"). */
export function inWords(daysToNext: number | undefined): string {
  if (daysToNext === undefined) return '';
  if (daysToNext <= 0) return 'any day';
  if (daysToNext === 1) return 'tomorrow';
  return `in ~${daysToNext} days`;
}
/** Short form for the medium widget's corner: "~14 days" */
export function shortWords(daysToNext: number | undefined): string {
  if (daysToNext === undefined) return '';
  if (daysToNext <= 0) return 'any day';
  if (daysToNext === 1) return 'tomorrow';
  return `~${daysToNext} days`;
}
