/**
 * Backup and export (spec: You > Your data).
 *  - Encrypted backup: one file with every record, encrypted with the same data key. It covers a broken sync
 *    or a deleted app on one device — not the loss of both devices (there is no recovery code by design).
 *  - Plain export: CSV of daily logs, or JSON of everything, on demand only.
 */
import { b64url, deriveSyncIdentity, fromB64url, openBlob, sealBlob } from './crypto';
import { mergeEnvelopes } from './merge';
import type { Store } from './store';
import type { DayLog, Envelope } from './types';

interface BackupFile { app: 'peryo-backup'; v: 1; vault: string; createdAt: string; blob: string }

const AAD = (vault: string) => `peryo:backup:v1:${vault}`;

export async function makeBackup(store: Store): Promise<Blob> {
  const { vaultId } = await deriveSyncIdentity(store.keys.dataKey);
  const blob = await sealBlob(store.keys.dataKey, AAD(vaultId), store.allEnvelopes());
  const file: BackupFile = { app: 'peryo-backup', v: 1, vault: vaultId, createdAt: new Date().toISOString(), blob };
  return new Blob([JSON.stringify(file)], { type: 'application/octet-stream' });
}

export async function restoreBackup(store: Store, text: string): Promise<{ added: number }> {
  let file: BackupFile;
  try { file = JSON.parse(text); } catch { throw new Error('This isn’t a Peryo backup file.'); }
  if (file?.app !== 'peryo-backup' || file.v !== 1) throw new Error('This isn’t a Peryo backup file.');
  const { vaultId } = await deriveSyncIdentity(store.keys.dataKey);
  if (file.vault !== vaultId) throw new Error('This backup was made with a different key, so this device can’t open it. Pair with the device that made it first.');
  const envs = await openBlob<Envelope[]>(store.keys.dataKey, AAD(vaultId), file.blob);
  const m = mergeEnvelopes(store.allEnvelopes(), envs);
  await store.applyRemote(m.toLocal);
  return { added: m.toLocal.length };
}

const CSV_COLS: (keyof DayLog)[] = [
  'date', 'flow', 'heavySigns', 'cramps', 'otherPain', 'fever', 'impact', 'reliefTried', 'reliefHelped', 'dayShape',
  'discharge', 'dischargeUnusual', 'breasts', 'breastSide', 'breastChanges', 'mood', 'skin', 'lhTest', 'pregnancyTest', 'note',
];

function cell(v: unknown): string {
  if (v === undefined || v === null) return '';
  const s = Array.isArray(v) ? v.join(' ') : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}=${x}`).join(' ') : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function daysCsv(days: Iterable<DayLog>): string {
  const rows = [...days].sort((a, b) => a.date.localeCompare(b.date));
  return [CSV_COLS.join(','), ...rows.map((d) => CSV_COLS.map((c) => cell(d[c])).join(','))].join('\n');
}

/** Hand a file to the iOS share sheet (Save to Files → iCloud Drive), or download it elsewhere. */
export async function shareFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ── Pairing payload ─────────────────────────────────────────────────────────
 * "PERYO1|<sync server origin>|<data key, base64url>". Only shown on request, for 60 seconds, never saved.
 */
export function pairingPayload(workerUrl: string, rawKey: Uint8Array): string {
  return `PERYO1|${workerUrl}|${b64url(rawKey)}`;
}

export function parsePairing(text: string, expectedWorker: string): Uint8Array {
  const parts = text.trim().split('|');
  if (parts.length !== 3 || parts[0] !== 'PERYO1') throw new Error('That isn’t a Peryo pairing code.');
  // Only pair with this app's own sync server — a code pointing anywhere else is refused.
  if (parts[1] !== expectedWorker) throw new Error('That code belongs to a different Peryo setup.');
  const raw = fromB64url(parts[2]);
  if (raw.length !== 32) throw new Error('That pairing code is incomplete.');
  return raw;
}
