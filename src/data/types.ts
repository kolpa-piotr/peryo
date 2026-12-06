import type { ISODate } from '../lib/dates';

/** Bumped when a record's inner shape changes; stored inside every record and bound into the encryption (AAD). */
export const SCHEMA_VERSION = 1;

export type Flow = 'none' | 'spotting' | 'light' | 'medium' | 'heavy';
export const FLOWS: Flow[] = ['none', 'spotting', 'light', 'medium', 'heavy'];

export type LifeStage =
  | 'cycling'
  | 'hormonal_contraception'
  | 'stopped_contraception'
  | 'pregnant'
  | 'postpartum'
  | 'perimenopause';

export type Activity = 'low' | 'moderate' | 'high';

export interface Profile {
  age?: number;
  heightCm?: number;
  weightKg?: number;
  activity?: Activity;
  lifeStage: LifeStage;
  /** date the life stage was set — used for "fresh start" after contraception/postpartum */
  lifeStageSince?: ISODate;
  usualCycleLength?: number;
  usualPeriodLength?: number;
  /** the last period start she entered during setup; used only to seed predictions */
  seedPeriodStart?: ISODate;
}

export interface Settings {
  setupDone: boolean;
  track: {
    phases: boolean;
    checkIn: boolean;
    sex: boolean;
    painkillers: boolean;
    aiTips: boolean;
  };
}

export interface DayLog {
  date: ISODate;
  flow?: Flow;
  // Phase 2 adds: heavy signs, pain, relief, discharge, breasts, mood, skin, impact, fever, tests, note
}

export interface PredictionSnapshot {
  /** the period start this prediction was counting from */
  fromStart: ISODate;
  madeOn: ISODate;
  mostLikely: ISODate;
  rangeStart: ISODate;
  rangeEnd: ISODate;
  confidence: 'low' | 'medium' | 'high';
}

export interface RecordMap {
  profile: Profile;
  settings: Settings;
  day: DayLog;
  prediction: PredictionSnapshot;
}
export type RecordType = keyof RecordMap;

/** What sits inside one encrypted blob. */
export interface Envelope<T extends RecordType = RecordType> {
  id: string;
  type: T;
  updatedAt: number;
  deviceId: string;
  schema: number;
  deleted?: boolean;
  data: RecordMap[T];
}

export const DEFAULT_SETTINGS: Settings = {
  setupDone: false,
  track: { phases: true, checkIn: true, sex: true, painkillers: true, aiTips: true },
};
