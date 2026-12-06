import type { ISODate } from '../lib/dates';
import type { Product } from './products';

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
  /** product ids shown in the painkiller log (catalog or custom) */
  myMedicines?: string[];
  track: {
    phases: boolean;
    checkIn: boolean;
    sex: boolean;
    painkillers: boolean;
    aiTips: boolean;
  };
  /** what the AI may see (phase 6). Off-switches are respected before anything leaves the device. */
  ai?: AiSharing;
  /** home-screen widget + reminders via Scriptable (phase 7). Undefined = off. */
  widget?: WidgetSettings;
}

export interface WidgetSettings {
  /** random 32-byte secretbox key, base64url — the widget's own key, separate from the data key */
  key: string;
  checkInTime: string | null; // "20:00", null = no check-in reminder
  soon: boolean; // the day before the next one is likely
  missed: boolean; // "Quick question for you"
  news: boolean; // "Something new in Insights"
}

export interface AiSharing {
  profile: boolean; // life stage
  sex: boolean; // sex log + desire
  notes: boolean; // free-text notes (flagged notes are never sent)
}
export const DEFAULT_AI_SHARING: AiSharing = { profile: true, sex: true, notes: false };

/* ── AI insights (phase 6) ── */
export interface AiItem { text: string; facts: string[] }
/** One short headline + one sentence. The visuals carry the rest. */
export interface BriefBody { headline: string; text: string; facts: string[] }
export interface TipBody { text: string; facts: string[] }
export interface Insight {
  /** 'brief:<cycle start>:<monday>' or 'tip:<monday of the week>' */
  key: string;
  kind: 'brief' | 'tip' | 'prep';
  createdAt: number;
  /** 'ai' = written by the model and passed the checks; 'template' = the fixed fallback */
  source: 'ai' | 'template';
  model?: string;
  body: BriefBody | TipBody;
}

/* ── Check-in vocabularies (keys map to Apple HealthKit where one exists; see HEALTHKIT below) ── */
export const HEAVY_SIGNS = ['hourly', 'double', 'clots', 'leaked'] as const;
export type HeavySign = (typeof HEAVY_SIGNS)[number];

export const OTHER_PAIN = ['lower_back', 'legs', 'migraine', 'headache', 'bowel', 'urination', 'shoulder_tip', 'mid_twinge', 'one_sided_sudden'] as const;
export type OtherPain = (typeof OTHER_PAIN)[number];

export const RELIEF_TRIED = ['heat', 'rest', 'movement', 'painkiller', 'other'] as const;
export type ReliefTried = (typeof RELIEF_TRIED)[number];
export type ReliefHelped = 'yes' | 'partly' | 'no';
export type DayShape = 'stayed_in' | 'went_out' | 'cut_short';

export const DISCHARGE = ['dry', 'sticky', 'creamy', 'watery', 'egg_white'] as const;
export type Discharge = (typeof DISCHARGE)[number];
export const DISCHARGE_UNUSUAL = ['grey', 'green_yellow', 'white_curdy', 'fishy', 'frothy', 'itch'] as const;
export type DischargeUnusual = (typeof DISCHARGE_UNUSUAL)[number];

export const BREASTS = ['none', 'tender', 'swollen'] as const;
export type Breasts = (typeof BREASTS)[number];
export type Side = 'left' | 'right' | 'both';
export const BREAST_CHANGES = ['lump', 'nipple', 'dimpling', 'hot_red'] as const;
export type BreastChange = (typeof BREAST_CHANGES)[number];

export const MOOD_ITEMS = ['irritability', 'low', 'anxiety', 'swings'] as const;
export type MoodItem = (typeof MOOD_ITEMS)[number];

export const SKIN = ['clear', 'acne', 'oily', 'dry'] as const;
export type Skin = (typeof SKIN)[number];

export type TestResult = 'negative' | 'positive';

export interface DayLog {
  date: ISODate;
  // 1 Bleeding
  flow?: Flow;
  heavySigns?: HeavySign[];
  // 2 Pain
  cramps?: number; // 0–10
  otherPain?: OtherPain[];
  fever?: boolean;
  impact?: boolean; // affected work or plans today
  // 3 Relief (period days only)
  reliefTried?: ReliefTried[];
  reliefHelped?: ReliefHelped;
  dayShape?: DayShape;
  // 4 Discharge
  discharge?: Discharge;
  dischargeUnusual?: DischargeUnusual[];
  // 5 Breasts
  breasts?: Breasts;
  breastSide?: Side;
  breastChanges?: BreastChange[];
  // 6 Mood, 1–6 each
  mood?: Partial<Record<MoodItem, number>>;
  // 7 Skin
  skin?: Skin;
  // Other logs
  lhTest?: TestResult;
  pregnancyTest?: TestResult;
  note?: string;
  /** set on the phone when the crisis scan matched this note — it is never sent to AI */
  noteFlagged?: boolean;
  checkInDone?: boolean;
}

/** Sex is its own record: never shown in widgets or notifications. Several per day are allowed. */
export interface SexLog {
  id: string;
  date: ISODate;
  kind: 'none' | 'partner' | 'solo';
  protection?: 'condom' | 'other' | 'none'; // for the record only
  desire?: number; // 1–5
  painDuring?: boolean;
  bleedingAfter?: boolean;
  dryness?: boolean;
}

export type DoseReason = 'cramps' | 'headache' | 'back' | 'other';

/** One painkiller intake. `time` is epoch ms so "last 24 hours" is exact; `date` is the local day. */
export interface Dose {
  id: string;
  productId: string;
  time: number;
  date: ISODate;
  count: number;
  /** she didn't note the time: `time` is then only noon of `date`, used for sorting — never shown or used for intervals */
  timeUnknown?: boolean;
  reason?: DoseReason;
  helped?: 'yes' | 'partly' | 'no';
}

/** A paired iPhone or iPad (spec: Device — name, last sync). */
export interface DeviceInfo {
  deviceId: string;
  name: string;
  lastSync: number;
}

/** A health note she dismissed — tied to the evidence date, so newer evidence brings it back. */
export interface NoteState {
  noteId: string;
  evidence: ISODate;
  dismissedAt: number;
}

/** Her answer to "Did you have a period around <date>?" — "no" means the long cycle is real. */
export interface CycleAnswer {
  cycleStart: ISODate;
  missedLog: 'no';
}

/** HealthKit identifiers for a clean export later (spec: "Symptom fields map to Apple HealthKit identifiers"). */
export const HEALTHKIT: Record<string, string> = {
  flow: 'HKCategoryTypeIdentifierMenstrualFlow',
  cramps: 'HKCategoryTypeIdentifierAbdominalCramps',
  lower_back: 'HKCategoryTypeIdentifierLowerBackPain',
  headache: 'HKCategoryTypeIdentifierHeadache',
  migraine: 'HKCategoryTypeIdentifierHeadache',
  discharge: 'HKCategoryTypeIdentifierCervicalMucusQuality',
  breasts: 'HKCategoryTypeIdentifierBreastPain',
  acne: 'HKCategoryTypeIdentifierAcne',
  mood: 'HKCategoryTypeIdentifierMoodChanges',
  fever: 'HKCategoryTypeIdentifierFever',
  lhTest: 'HKCategoryTypeIdentifierOvulationTestResult',
  pregnancyTest: 'HKCategoryTypeIdentifierPregnancyTestResult',
  sex: 'HKCategoryTypeIdentifierSexualActivity',
  spotting: 'HKCategoryTypeIdentifierIntermenstrualBleeding',
};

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
  sex: SexLog;
  cycleAnswer: CycleAnswer;
  dose: Dose;
  product: Product;
  noteState: NoteState;
  device: DeviceInfo;
  insight: Insight;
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
  /** day records only: when each field last changed, so iPhone and iPad edits merge field by field */
  ft?: Record<string, number>;
  data: RecordMap[T];
}

export const DEFAULT_SETTINGS: Settings = {
  setupDone: false,
  track: { phases: true, checkIn: true, sex: true, painkillers: true, aiTips: true },
};
