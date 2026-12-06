/**
 * Sync between iPhone and iPad through the Cloudflare Worker (spec, phase 5).
 * On opening, when the app comes back to the foreground and a few seconds after each change:
 * download the encrypted snapshot → merge record by record with this device's copy → re-encrypt → upload
 * with a version check (a conflict re-merges instead of overwriting). The server only ever sees ciphertext.
 */
import { deriveSyncIdentity, openBlob, sealBlob } from './crypto';
import { mergeEnvelopes } from './merge';
import type { Store } from './store';
import type { Envelope } from './types';

export const WORKER_URL: string = typeof __WORKER_URL__ === 'string' ? __WORKER_URL__ : '';

interface SyncConfig { enabled: boolean; version: number; lastSync?: number }

export interface SyncStatus {
  available: boolean; // a sync server is deployed
  enabled: boolean;
  state: 'idle' | 'syncing' | 'error' | 'offline';
  lastSync?: number;
  error?: string;
}

const AAD = (vaultId: string) => `peryo:snapshot:v1:${vaultId}`;

export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  return 'This device';
}

export class Sync {
  status: SyncStatus = { available: !!WORKER_URL, enabled: false, state: 'idle' };
  private cfg: SyncConfig = { enabled: false, version: 0 };
  private listeners = new Set<() => void>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private store: Store, private onRemoteDeleted: () => void) {}

  subscribe(l: () => void) { this.listeners.add(l); return () => this.listeners.delete(l); }
  private set(p: Partial<SyncStatus>) { this.status = { ...this.status, ...p }; this.listeners.forEach((l) => l()); }

  async init(): Promise<void> {
    this.cfg = (await this.store.meta<SyncConfig>('sync')) ?? { enabled: false, version: 0 };
    this.set({ enabled: this.cfg.enabled, lastSync: this.cfg.lastSync });
    this.store.onLocalWrite = () => this.schedule();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.syncNow(); });
    addEventListener('online', () => this.syncNow());
    if (this.cfg.enabled) await this.syncNow();
  }

  private async saveCfg(p: Partial<SyncConfig>) {
    this.cfg = { ...this.cfg, ...p };
    await this.store.setMeta('sync', this.cfg);
    this.set({ enabled: this.cfg.enabled, lastSync: this.cfg.lastSync });
  }

  /** a few seconds after a change, so a check-in's steps go up in one upload */
  schedule(ms = 4000) {
    if (!this.cfg.enabled) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.syncNow(), ms);
  }

  async enable(): Promise<void> {
    await this.saveCfg({ enabled: true, version: 0 });
    await this.syncNow();
  }

  async disable(): Promise<void> {
    await this.saveCfg({ enabled: false });
  }

  async syncNow(): Promise<void> {
    if (!WORKER_URL || !this.cfg.enabled) return;
    if (this.running) { this.again = true; return this.running; }
    this.running = this.run().finally(() => {
      this.running = null;
      if (this.again) { this.again = false; this.syncNow(); }
    });
    return this.running;
  }

  private async request(method: string, vaultId: string, token: string, body?: unknown): Promise<Response> {
    return fetch(`${WORKER_URL}/v1/vault/${vaultId}`, {
      method,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  private async run(): Promise<void> {
    if (!navigator.onLine) { this.set({ state: 'offline' }); return; }
    this.set({ state: 'syncing', error: undefined });
    try {
      const { dataKey } = this.store.keys;
      const { vaultId, authToken } = await deriveSyncIdentity(dataKey);
      for (let attempt = 0; attempt < 3; attempt++) {
        const res = await this.request('GET', vaultId, authToken);
        if (res.status === 410) { this.onRemoteDeleted(); return; }
        let remote: Envelope[] = [];
        let version = 0;
        if (res.ok) {
          const j = (await res.json()) as { version: number; blob: string };
          remote = await openBlob<Envelope[]>(dataKey, AAD(vaultId), j.blob);
          version = j.version;
        } else if (res.status !== 404) {
          throw new Error(res.status === 401 ? 'This device isn’t paired with that vault.' : `Server answered ${res.status}`);
        }
        const m = mergeEnvelopes(this.store.allEnvelopes(), remote);
        await this.store.applyRemote(m.toLocal);
        if (!m.needUpload) { await this.done(version); return; }
        const blob = await sealBlob(dataKey, AAD(vaultId), m.merged);
        const put = await this.request('PUT', vaultId, authToken, { version, blob });
        if (put.ok) { await this.done(((await put.json()) as { version: number }).version); return; }
        if (put.status === 409) continue; // someone saved meanwhile → download and merge again
        if (put.status === 410) { this.onRemoteDeleted(); return; }
        throw new Error(put.status === 403 ? 'The sync server refused a new vault.' : `Server answered ${put.status}`);
      }
      throw new Error('Too many conflicts — will try again.');
    } catch (e) {
      this.set({ state: navigator.onLine ? 'error' : 'offline', error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async done(version: number) {
    const now = Date.now();
    await this.saveCfg({ version, lastSync: now });
    this.set({ state: 'idle' });
    // Keep this device's entry in the device list fresh (at most once an hour)
    const me = this.store.state.devices.find((d) => d.deviceId === this.store.deviceId);
    if (!me || now - me.lastSync > 3_600_000) await this.store.saveDevice({ deviceId: this.store.deviceId, name: deviceName(), lastSync: now });
  }

  /** "Delete everything": remove the server copy too; the other device wipes itself on its next sync. */
  async deleteRemote(): Promise<void> {
    if (!WORKER_URL || !this.cfg.enabled) return;
    const { vaultId, authToken } = await deriveSyncIdentity(this.store.keys.dataKey);
    await this.request('DELETE', vaultId, authToken);
  }
}
