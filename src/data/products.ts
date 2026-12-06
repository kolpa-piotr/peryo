/**
 * Painkiller products.
 *
 * Rule (spec + rule set): the app shows what was logged next to what the product's own leaflet says.
 * It never calculates a dose, recommends a medicine or counts down to the next dose.
 *
 * Only products whose leaflet has been checked carry `leaflet` limits. Everything else is listed by
 * ingredient (so the cross-product checks still work) with "check the leaflet in your pack".
 * She can add her own product with the limits from her pack's leaflet (source: "your pack").
 */

export type Ingredient = 'naproxen' | 'ibuprofen' | 'ketoprofen' | 'dexketoprofen' | 'aspirin' | 'paracetamol' | 'metamizole' | 'drotaverine' | 'caffeine';

export const NSAIDS = new Set<Ingredient>(['naproxen', 'ibuprofen', 'ketoprofen', 'dexketoprofen', 'aspirin']);

export const INGREDIENT_NAMES: Record<Ingredient, string> = {
  naproxen: 'naproxen', ibuprofen: 'ibuprofen', ketoprofen: 'ketoprofen', dexketoprofen: 'dexketoprofen',
  aspirin: 'aspirin', paracetamol: 'paracetamol', metamizole: 'metamizole', drotaverine: 'drotaverine', caffeine: 'caffeine',
};

export type Unit = 'tablet' | 'capsule' | 'sachet';

export interface Leaflet {
  /** leaflet wording, shown as is */
  firstDoseText?: string;
  singleDoseText: string;
  minIntervalH?: number;
  intervalText?: string;
  /** units per day the leaflet allows without a doctor */
  maxPerDay?: number;
  /** days the leaflet allows without a doctor */
  maxDays?: number;
  source: string;
  sourceUrl?: string;
  /** when the limits were checked against the leaflet */
  checked: string;
}

export interface Product {
  id: string;
  name: string;
  unit: Unit;
  ingredients: { ingredient: Ingredient; mg: number }[];
  leaflet?: Leaflet;
  custom?: boolean;
}

export const CATALOG: Product[] = [
  {
    id: 'dolormin_frauen',
    name: 'Dolormin für Frauen',
    unit: 'tablet',
    ingredients: [{ ingredient: 'naproxen', mg: 250 }],
    leaflet: {
      firstDoseText: '2 tablets (500 mg naproxen)',
      singleDoseText: '1 tablet (250 mg naproxen)',
      minIntervalH: 8,
      intervalText: '8–12 hours',
      maxPerDay: 3,
      maxDays: 4,
      source: 'German leaflet (Gebrauchsinformation), Kenvue Germany GmbH; aponet.de, status 1 Aug 2026',
      sourceUrl: 'https://www.aponet.de/service/arzneimitteldatenbank/arzneimittel/anwendungsdetails/anwendungshinweise/3341003800/naproxen',
      checked: '2026-12-06',
    },
  },
  // Listed by ingredient only — leaflet limits to be verified before they are shown (spec open item).
  { id: 'ibuprofen_200', name: 'Ibuprofen 200 mg', unit: 'tablet', ingredients: [{ ingredient: 'ibuprofen', mg: 200 }] },
  { id: 'ibuprofen_400', name: 'Ibuprofen 400 mg', unit: 'tablet', ingredients: [{ ingredient: 'ibuprofen', mg: 400 }] },
  { id: 'paracetamol_500', name: 'Paracetamol 500 mg', unit: 'tablet', ingredients: [{ ingredient: 'paracetamol', mg: 500 }] },
  { id: 'naproxen_220', name: 'Naproxen sodium 220 mg (e.g. Aleve)', unit: 'tablet', ingredients: [{ ingredient: 'naproxen', mg: 200 }] },
  { id: 'ketonal_active', name: 'Ketonal Active 50 mg', unit: 'capsule', ingredients: [{ ingredient: 'ketoprofen', mg: 50 }] },
  { id: 'dexak', name: 'Dexak 25 mg sachet', unit: 'sachet', ingredients: [{ ingredient: 'dexketoprofen', mg: 25 }] },
  { id: 'aspirin_500', name: 'Aspirin 500 mg', unit: 'tablet', ingredients: [{ ingredient: 'aspirin', mg: 500 }] },
  { id: 'pyralgina', name: 'Pyralgina 500 mg (metamizole)', unit: 'tablet', ingredients: [{ ingredient: 'metamizole', mg: 500 }] },
  { id: 'ibu_para', name: 'Ibuprofen 200 mg + paracetamol 500 mg', unit: 'tablet', ingredients: [{ ingredient: 'ibuprofen', mg: 200 }, { ingredient: 'paracetamol', mg: 500 }] },
  { id: 'no_spa', name: 'No-Spa 40 mg (drotaverine)', unit: 'tablet', ingredients: [{ ingredient: 'drotaverine', mg: 40 }] },
];

export const DEFAULT_MY_MEDICINES = ['dolormin_frauen'];

export const UNIT_WORD: Record<Unit, [string, string]> = {
  tablet: ['tablet', 'tablets'],
  capsule: ['capsule', 'capsules'],
  sachet: ['sachet', 'sachets'],
};

export function units(n: number, u: Unit): string {
  return `${n} ${UNIT_WORD[u][n === 1 ? 0 : 1]}`;
}
