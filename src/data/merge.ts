/**
 * Merge two copies of the vault record by record (spec, phase 5):
 *  - the newer change wins (updatedAt, ties broken by device id);
 *  - a DayLog merges field by field using per-field change times, so a check-in on the iPad and a
 *    period logged on the iPhone for the same day both survive;
 *  - deletions are tombstones, so they win over older edits too.
 * Every device keeps its full copy and always uploads the merge, so the copies converge.
 */
import type { Envelope } from './types';

export interface MergeResult {
  /** records to write into this device's local store */
  toLocal: Envelope[];
  /** true when the merged copy has something the remote copy lacks */
  needUpload: boolean;
  merged: Envelope[];
}

function newer(a: Envelope, b: Envelope): Envelope {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  return a.deviceId >= b.deviceId ? a : b;
}

/** When a field last changed on this copy; a field this copy never touched counts as never set (−1). */
const fieldTime = (e: Envelope, k: string) => e.ft?.[k] ?? (k in (e.data as object) ? e.updatedAt : -1);

export function mergeDay(a: Envelope<'day'>, b: Envelope<'day'>): Envelope<'day'> {
  const keys = new Set<string>([
    ...Object.keys(a.data), ...Object.keys(b.data), ...Object.keys(a.ft ?? {}), ...Object.keys(b.ft ?? {}),
  ]);
  keys.delete('date');
  const data: Record<string, unknown> = { date: a.data.date };
  const ft: Record<string, number> = {};
  for (const k of keys) {
    const ta = fieldTime(a, k), tb = fieldTime(b, k);
    const win = ta > tb || (ta === tb && a.deviceId >= b.deviceId) ? a : b;
    const v = (win.data as unknown as Record<string, unknown>)[k];
    if (v !== undefined) data[k] = v;
    ft[k] = Math.max(ta, tb);
  }
  const latest = newer(a, b) as Envelope<'day'>;
  const empty = Object.keys(data).every((k) => k === 'date');
  return { ...latest, updatedAt: Math.max(a.updatedAt, b.updatedAt), data: data as unknown as Envelope<'day'>['data'], ft, deleted: empty };
}

const same = (a: Envelope, b: Envelope) =>
  a.updatedAt === b.updatedAt && a.deviceId === b.deviceId && !!a.deleted === !!b.deleted &&
  JSON.stringify(a.data) === JSON.stringify(b.data);

export function mergeEnvelopes(local: Envelope[], remote: Envelope[]): MergeResult {
  const L = new Map(local.map((e) => [e.id, e]));
  const R = new Map(remote.map((e) => [e.id, e]));
  const toLocal: Envelope[] = [];
  const merged: Envelope[] = [];
  let needUpload = false;
  for (const id of new Set([...L.keys(), ...R.keys()])) {
    const l = L.get(id), r = R.get(id);
    let m: Envelope;
    if (!l) m = r!;
    else if (!r) m = l;
    else if (l.type === 'day' && r.type === 'day') m = mergeDay(l as Envelope<'day'>, r as Envelope<'day'>);
    else m = newer(l, r);
    merged.push(m);
    if (!l || !same(m, l)) toLocal.push(m);
    if (!r || !same(m, r)) needUpload = true;
  }
  return { toLocal, needUpload, merged };
}
