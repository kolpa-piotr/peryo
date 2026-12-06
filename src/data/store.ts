import { useEffect, useState } from 'preact/hooks';
import { naturalId, randomId } from './crypto';
import { Vault } from './db';
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type DayLog,
  type Envelope,
  type PredictionSnapshot,
  type Profile,
  type RecordMap,
  type RecordType,
  type Settings,
} from './types';
import type { ISODate } from '../lib/dates';

/**
 * The decrypted working copy lives only in memory. Every change is written back
 * encrypted straight away. UI components subscribe with useStore().
 */
export interface State {
  ready: boolean;
  profile: Profile;
  settings: Settings;
  days: Map<ISODate, DayLog>;
  predictions: PredictionSnapshot[];
}

type Listener = () => void;

export class Store {
  state: State = {
    ready: false,
    profile: { lifeStage: 'cycling' },
    settings: DEFAULT_SETTINGS,
    days: new Map(),
    predictions: [],
  };
  private listeners = new Set<Listener>();
  private envelopes = new Map<string, Envelope>();

  constructor(private vault: Vault) {}

  static async open(dbName?: string): Promise<Store> {
    const store = new Store(await Vault.open(dbName));
    await store.reload();
    return store;
  }

  async reload(): Promise<void> {
    const all = await this.vault.loadAll();
    this.envelopes.clear();
    for (const e of all) this.envelopes.set(e.id, e);
    this.rebuild();
  }

  private rebuild(): void {
    const days = new Map<ISODate, DayLog>();
    const predictions: PredictionSnapshot[] = [];
    let profile: Profile = { lifeStage: 'cycling' };
    let settings: Settings = DEFAULT_SETTINGS;
    for (const e of this.envelopes.values()) {
      if (e.deleted) continue;
      switch (e.type) {
        case 'profile': profile = e.data as Profile; break;
        case 'settings': settings = { ...DEFAULT_SETTINGS, ...(e.data as Settings) }; break;
        case 'day': { const d = e.data as DayLog; days.set(d.date, d); break; }
        case 'prediction': predictions.push(e.data as PredictionSnapshot); break;
      }
    }
    predictions.sort((a, b) => a.fromStart.localeCompare(b.fromStart));
    this.state = { ready: true, profile, settings, days, predictions };
    this.listeners.forEach((l) => l());
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private async write<T extends RecordType>(id: string, type: T, data: RecordMap[T], deleted = false): Promise<void> {
    const env: Envelope<T> = {
      id,
      type,
      data,
      deleted,
      updatedAt: Date.now(),
      deviceId: this.vault.deviceId,
      schema: SCHEMA_VERSION,
    };
    this.envelopes.set(id, env as Envelope);
    this.rebuild();
    await this.vault.put(env as Envelope);
  }

  private idFor(key: string): Promise<string> {
    return naturalId(this.vault.keys.idKey, key);
  }

  async saveProfile(p: Profile): Promise<void> {
    await this.write(await this.idFor('profile'), 'profile', p);
  }

  async saveSettings(s: Settings): Promise<void> {
    await this.write(await this.idFor('settings'), 'settings', s);
  }

  /** Merge fields into a day's log. Passing flow: undefined clears it. */
  async updateDay(date: ISODate, patch: Partial<DayLog>): Promise<void> {
    const prev = this.state.days.get(date) ?? { date };
    const next: DayLog = { ...prev, ...patch, date };
    const empty = Object.entries(next).every(([k, v]) => k === 'date' || v === undefined);
    // An emptied day is kept as a tombstone so a later sync can tell it was cleared on purpose.
    await this.write(await this.idFor(`day:${date}`), 'day', next, empty);
  }

  /** Saves the first prediction made for each cycle, so Insights can measure accuracy later. */
  async rememberPrediction(p: PredictionSnapshot): Promise<void> {
    if (this.state.predictions.some((x) => x.fromStart === p.fromStart)) return;
    await this.write(await this.idFor(`prediction:${p.fromStart}`), 'prediction', p);
  }

  exportPlain(): object {
    const { profile, settings, days, predictions } = this.state;
    return {
      app: 'Peryo',
      exportedAt: new Date().toISOString(),
      schema: SCHEMA_VERSION,
      profile,
      settings,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      predictions,
    };
  }

  async wipeEverything(): Promise<void> {
    await this.vault.wipe();
  }

  /** for tests */
  get rawVault(): Vault { return this.vault; }
}

export { randomId };

let singleton: Promise<Store> | null = null;
export function getStore(): Promise<Store> {
  singleton ??= Store.open();
  return singleton;
}

export function useStore(store: Store): State {
  const [, force] = useState(0);
  useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
  return store.state;
}
