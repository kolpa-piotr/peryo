/**
 * Builds the widget's small summary and uploads it encrypted with the widget key (phase 7).
 * Contents: anchor dates, check-in done, reminder switches. Never sex, notes, symptoms or health notes.
 */
import { addDays, type ISODate } from '../lib/dates';
import type { Prediction } from '../engine/predict';
import type { PrepCard } from '../engine/prep';
import type { DayLog, Insight, WidgetSettings } from '../data/types';
import { deriveSyncIdentity } from '../data/crypto';
import { WORKER_URL } from '../data/sync';
import { fromB64, sealWidget, widgetId, type WidgetBlob } from './shared';

export const APP_URL = 'https://kolpa-piotr.github.io/peryo/';

export function buildBlob(p: Prediction, days: Map<ISODate, DayLog>, w: WidgetSettings, insights: Insight[], today: ISODate, now = Date.now(), prep: PrepCard[] = []): WidgetBlob {
  const checkIns: string[] = [];
  for (let i = -2; i <= 0; i++) { const d = addDays(today, i); if (days.get(d)?.checkInDone) checkIns.push(d); }
  const latest = [...insights].filter((i) => i.kind === 'brief' && i.source === 'ai').sort((a, b) => b.createdAt - a.createdAt)[0];
  const ok = p.status === 'ok';
  return {
    v: 1,
    made: now,
    app: APP_URL,
    paused: p.status === 'paused' || undefined,
    lastStart: ok ? p.lastStart : undefined,
    cycleLength: Math.round(p.cycleLength * 10) / 10,
    periodLength: p.periodLength,
    nextStart: ok ? (p.lateByDays ? today : p.nextStart) : undefined, // late → "any day", never a made-up "tomorrow"
    rangeStart: ok && !p.lateByDays ? p.rangeStart : undefined,
    checkIns,
    missedLog: !!p.missedLogQuestion || undefined,
    news: latest ? { id: latest.key, at: latest.createdAt } : undefined,
    remind: { checkIn: w.checkInTime, soon: w.soon, missed: w.missed, news: w.news },
    egg: ok && !p.hideFertility ? p.eggRelease : undefined,
    prep: prep.length ? prep.slice(0, 2).map((c) => ({
      title: c.title, when: c.when,
      ai: ((insights.find((i) => i.key === c.key && i.source === 'ai')?.body as { text?: string } | undefined)?.text) || undefined,
      items: c.items.slice(0, 5).map((it) => it.text),
    })) : undefined,
  };
}

export function newWidgetKey(): string {
  const k = crypto.getRandomValues(new Uint8Array(32));
  let s = '';
  for (const b of k) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function uploadWidget(dataKey: CryptoKey, w: WidgetSettings, blob: WidgetBlob): Promise<boolean> {
  if (!WORKER_URL) return false;
  const key = fromB64(w.key);
  const sealed = sealWidget(blob, key, crypto.getRandomValues(new Uint8Array(24)));
  const { vaultId, authToken } = await deriveSyncIdentity(dataKey);
  try {
    const r = await fetch(`${WORKER_URL}/v1/widget/${vaultId}`, {
      method: 'PUT', mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ wid: widgetId(key), blob: sealed }),
    });
    return r.ok;
  } catch { return false; }
}

export async function removeWidget(dataKey: CryptoKey): Promise<void> {
  if (!WORKER_URL) return;
  const { vaultId, authToken } = await deriveSyncIdentity(dataKey);
  try {
    await fetch(`${WORKER_URL}/v1/widget/${vaultId}`, { method: 'DELETE', mode: 'cors', credentials: 'omit', headers: { Authorization: `Bearer ${authToken}` } });
  } catch { /* offline: the server copy is replaced next time or removed with the vault */ }
}
