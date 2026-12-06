import { useEffect, useState } from 'preact/hooks';
import { naturalId, randomId } from './crypto';
import { Vault } from './db';
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type CycleAnswer,
  type DayLog,
  type Dose,
  type NoteState,
  type DeviceInfo,
  type Envelope,
  type Insight,
  type PredictionSnapshot,
  type Profile,
  type RecordMap,
  type RecordType,
  type Settings,
  type SexLog,
} from './types';
import type { Product } from './products';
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
  sex: SexLog[];
  cycleAnswers: CycleAnswer[];
  doses: Dose[];
  customProducts: Product[];
  noteStates: NoteState[];
  devices: DeviceInfo[];
  insights: Insight[];
}

type Listener = () => void;

export class Store {
  state: State = {
    ready: false,
    profile: { lifeStage: 'cycling' },
    settings: DEFAULT_SETTINGS,
    days: new Map(),
    predictions: [],
    sex: [],
    cycleAnswers: [],
    doses: [],
    customProducts: [],
    noteStates: [],
    devices: [],
    insights: [],
  };
  private listeners = new Set<Listener>();
  /** fired after every change made on this device (not after applying synced records) */
  onLocalWrite: (() => void) | null = null;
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
    const sex: SexLog[] = [];
    const cycleAnswers: CycleAnswer[] = [];
    const doses: Dose[] = [];
    const customProducts: Product[] = [];
    const noteStates: NoteState[] = [];
    const devices: DeviceInfo[] = [];
    const insights: Insight[] = [];
    let profile: Profile = { lifeStage: 'cycling' };
    let settings: Settings = DEFAULT_SETTINGS;
    for (const e of this.envelopes.values()) {
      if (e.deleted) continue;
      switch (e.type) {
        case 'profile': profile = e.data as Profile; break;
        case 'settings': settings = { ...DEFAULT_SETTINGS, ...(e.data as Settings) }; break;
        case 'day': { const d = e.data as DayLog; days.set(d.date, d); break; }
        case 'prediction': predictions.push(e.data as PredictionSnapshot); break;
        case 'sex': sex.push(e.data as SexLog); break;
        case 'cycleAnswer': cycleAnswers.push(e.data as CycleAnswer); break;
        case 'dose': doses.push(e.data as Dose); break;
        case 'product': customProducts.push(e.data as Product); break;
        case 'noteState': noteStates.push(e.data as NoteState); break;
        case 'device': devices.push(e.data as DeviceInfo); break;
        case 'insight': insights.push(e.data as Insight); break;
      }
    }
    predictions.sort((a, b) => a.fromStart.localeCompare(b.fromStart));
    sex.sort((a, b) => a.date.localeCompare(b.date));
    doses.sort((a, b) => a.time - b.time);
    insights.sort((a, b) => a.createdAt - b.createdAt);
    this.state = { ready: true, profile, settings, days, predictions, sex, cycleAnswers, doses, customProducts, noteStates, devices, insights };
    this.listeners.forEach((l) => l());
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private async write<T extends RecordType>(id: string, type: T, data: RecordMap[T], deleted = false, ft?: Record<string, number>, now = Date.now()): Promise<void> {
    const env: Envelope<T> = {
      id,
      type,
      data,
      deleted,
      updatedAt: now,
      deviceId: this.vault.deviceId,
      schema: SCHEMA_VERSION,
      ...(ft ? { ft } : {}),
    };
    this.envelopes.set(id, env as Envelope);
    this.rebuild();
    await this.vault.put(env as Envelope);
    this.onLocalWrite?.();
  }

  /** Every record including tombstones — what sync uploads. */
  allEnvelopes(): Envelope[] {
    return [...this.envelopes.values()];
  }

  /** Write records that came from the other device (already merged). */
  async applyRemote(envs: Envelope[]): Promise<void> {
    if (!envs.length) return;
    for (const e of envs) {
      this.envelopes.set(e.id, e);
      await this.vault.put(e);
    }
    this.rebuild();
  }

  get deviceId(): string { return this.vault.deviceId; }
  get keys() { return this.vault.keys; }
  meta<T>(key: string) { return this.vault.getMeta<T>(key); }
  setMeta(key: string, value: unknown) { return this.vault.setMeta(key, value); }

  /** Pairing on a new device: take the iPhone's key and start from an empty store. */
  async adoptKey(raw: Uint8Array): Promise<void> {
    await this.vault.adoptKey(raw);
    this.envelopes.clear();
    this.rebuild();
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

  /** Merge fields into a day's log. A field set to undefined (or an empty list / empty text) is cleared. */
  async updateDay(date: ISODate, patch: Partial<DayLog>): Promise<void> {
    const prev = this.state.days.get(date) ?? { date };
    const next: DayLog = { ...prev, ...patch, date };
    // Per-field change times let the iPhone and iPad merge the same day field by field
    const id = await this.idFor(`day:${date}`);
    const now = Date.now();
    const ft: Record<string, number> = { ...(this.envelopes.get(id)?.ft ?? {}) };
    for (const k of Object.keys(patch)) if (k !== 'date') ft[k] = now;
    for (const [k, v] of Object.entries(next)) {
      const blank = v === undefined || (Array.isArray(v) && v.length === 0) || v === ''
        || (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0);
      if (blank) delete (next as unknown as Record<string, unknown>)[k];
    }
    const empty = Object.keys(next).every((k) => k === 'date');
    // An emptied day is kept as a tombstone so a later sync can tell it was cleared on purpose.
    await this.write(id, 'day', next, empty, ft, now);
  }

  /** Saves the first prediction made for each cycle, so Insights can measure accuracy later. */
  async rememberPrediction(p: PredictionSnapshot): Promise<void> {
    if (this.state.predictions.some((x) => x.fromStart === p.fromStart)) return;
    await this.write(await this.idFor(`prediction:${p.fromStart}`), 'prediction', p);
  }

  async saveSex(log: Omit<SexLog, 'id'> & { id?: string }): Promise<void> {
    const id = log.id ?? randomId();
    await this.write(id, 'sex', { ...log, id });
  }

  async deleteSex(log: SexLog): Promise<void> {
    await this.write(log.id, 'sex', log, true);
  }

  async saveDose(d: Omit<Dose, 'id'> & { id?: string }): Promise<void> {
    const id = d.id ?? randomId();
    await this.write(id, 'dose', { ...d, id });
  }

  async deleteDose(d: Dose): Promise<void> {
    await this.write(d.id, 'dose', d, true);
  }

  async saveProduct(p: Product): Promise<void> {
    await this.write(p.id, 'product', { ...p, custom: true });
  }

  async saveDevice(info: { deviceId: string; name: string; lastSync: number }): Promise<void> {
    await this.write(await this.idFor(`device:${info.deviceId}`), 'device', info);
  }

  async dismissNote(noteId: string, evidence: ISODate): Promise<void> {
    await this.write(await this.idFor(`note:${noteId}`), 'noteState', { noteId, evidence, dismissedAt: Date.now() });
  }

  /** One record per key, so iPhone and iPad writing the same cycle's analysis end up with one. */
  async saveInsight(i: Insight): Promise<void> {
    await this.write(await this.idFor(`insight:${i.key}`), 'insight', i);
  }

  async answerMissedLog(cycleStart: ISODate): Promise<void> {
    await this.write(await this.idFor(`cycleAnswer:${cycleStart}`), 'cycleAnswer', { cycleStart, missedLog: 'no' });
  }

  exportPlain(): object {
    const { profile, settings, days, predictions, sex, cycleAnswers, doses, customProducts } = this.state;
    return {
      app: 'Peryo',
      exportedAt: new Date().toISOString(),
      schema: SCHEMA_VERSION,
      profile,
      settings,
      days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
      predictions,
      sex,
      cycleAnswers,
      doses,
      customProducts,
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
