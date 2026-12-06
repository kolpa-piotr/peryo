/**
 * Painkiller facts — pure code, no UI. Rule set: "Painkiller tracking should show leaflet limits and never
 * calculate doses". Every output here is either a total of what was logged, a reproduction of the product's
 * leaflet, or a fixed safety display keyed by id. Nothing says "you can take X more", nothing counts down.
 */
import { addDays, type ISODate } from '../lib/dates';
import type { Dose, LifeStage } from '../data/types';
import { NSAIDS, type Ingredient, type Product } from '../data/products';

const H = 3_600_000;

export interface ProductTotal {
  product: Product;
  /** units logged in the last 24 hours */
  count24: number;
  /** mg per ingredient in the last 24 hours */
  mg24: Partial<Record<Ingredient, number>>;
  /** the doses behind it, oldest first */
  doses24: Dose[];
  lastDose?: Dose;
  /** minutes since the last logged dose of this product (any time) */
  minutesSinceLast?: number;
  overLeafletMax: boolean;
}

export type SafetyKey = 'over_max' | 'two_nsaids' | 'two_paracetamol' | 'consecutive_days' | 'metamizole' | 'pregnancy_nsaid';

export interface Safety {
  key: SafetyKey;
  /** urgent: shown prominently (over the leaflet max); check: talk to a pharmacist/doctor; info: calm card */
  level: 'urgent' | 'check' | 'info';
  products: Product[];
  /** extra numbers for the fixed copy (e.g. total paracetamol mg, number of days) */
  value?: number;
}

export interface PainkillerFacts {
  totals: ProductTotal[];
  safety: Safety[];
  countToday: number;
  lastToday?: Dose;
  /** distinct days with any painkiller since `since` (e.g. this cycle's start) */
  daysWithPainkillers: number;
}

export function findProduct(id: string, catalog: Product[]): Product | undefined {
  return catalog.find((p) => p.id === id);
}

function ingredientsOf(p: Product): Set<Ingredient> {
  return new Set(p.ingredients.map((i) => i.ingredient));
}

/** Calendar days in a row (ending today or yesterday) on which a dose containing `ing` was logged. */
export function consecutiveDays(doses: Dose[], products: Product[], ing: Ingredient, todayDate: ISODate): number {
  const days = new Set(
    doses.filter((d) => {
      const p = findProduct(d.productId, products);
      return p && ingredientsOf(p).has(ing);
    }).map((d) => d.date),
  );
  let start = todayDate;
  if (!days.has(start)) start = addDays(todayDate, -1);
  let n = 0;
  for (let d = start; days.has(d); d = addDays(d, -1)) n++;
  return n;
}

export function painkillerFacts(
  doses: Dose[],
  products: Product[],
  now: number,
  todayDate: ISODate,
  lifeStage: LifeStage,
  since?: ISODate,
): PainkillerFacts {
  // A dose without a time counts toward "the last 24 h" only on its own day (conservative), and is never used for
  // "last taken … ago" or intervals.
  const last24 = doses.filter((d) => (d.timeUnknown ? d.date === todayDate : d.time <= now && d.time > now - 24 * H));

  // Per-product totals
  const byProduct = new Map<string, ProductTotal>();
  for (const d of doses) {
    const product = findProduct(d.productId, products);
    if (!product) continue;
    let t = byProduct.get(product.id);
    if (!t) {
      t = { product, count24: 0, mg24: {}, doses24: [], overLeafletMax: false };
      byProduct.set(product.id, t);
    }
    if (!d.timeUnknown && d.time <= now) {
      t.lastDose = d;
      t.minutesSinceLast = Math.round((now - d.time) / 60_000);
    }
    if (last24.includes(d)) {
      t.count24 += d.count;
      t.doses24.push(d);
      for (const i of product.ingredients) t.mg24[i.ingredient] = (t.mg24[i.ingredient] ?? 0) + i.mg * d.count;
    }
  }
  for (const t of byProduct.values()) {
    const max = t.product.leaflet?.maxPerDay;
    t.overLeafletMax = max !== undefined && t.count24 > max;
  }
  const totals = [...byProduct.values()].filter((t) => t.count24 > 0 || t.lastDose);
  const recent = totals.filter((t) => t.count24 > 0);

  const safety: Safety[] = [];

  // Over the leaflet maximum (per product, rolling 24 h) — prominent
  const over = recent.filter((t) => t.overLeafletMax).map((t) => t.product);
  if (over.length) safety.push({ key: 'over_max', level: 'urgent', products: over });

  // Two different NSAIDs within 24 h — leaflets say not to combine [S]
  const nsaidIngs = new Set<Ingredient>();
  const nsaidProducts: Product[] = [];
  for (const t of recent) {
    const ings = [...ingredientsOf(t.product)].filter((i) => NSAIDS.has(i));
    if (ings.length) { ings.forEach((i) => nsaidIngs.add(i)); nsaidProducts.push(t.product); }
  }
  if (nsaidIngs.size >= 2) safety.push({ key: 'two_nsaids', level: 'check', products: nsaidProducts });

  // Two different products containing paracetamol within 24 h ("hidden paracetamol") [S]
  const paraProducts = recent.filter((t) => ingredientsOf(t.product).has('paracetamol'));
  if (paraProducts.length >= 2) {
    const mg = paraProducts.reduce((a, t) => a + (t.mg24.paracetamol ?? 0), 0);
    safety.push({ key: 'two_paracetamol', level: 'check', products: paraProducts.map((t) => t.product), value: mg });
  }

  // More consecutive days than the leaflet allows without a doctor [S durations, I trigger]
  for (const t of totals) {
    const maxDays = t.product.leaflet?.maxDays;
    if (!maxDays) continue;
    const main = t.product.ingredients[0].ingredient;
    const n = consecutiveDays(doses, products, main, todayDate);
    if (n > maxDays) safety.push({ key: 'consecutive_days', level: 'check', products: [t.product], value: n });
  }

  // Metamizole: a calm card during use and a few days after, not tied to dose [S EMA 2024]
  const meta = doses.filter((d) => (d.timeUnknown ? d.date >= addDays(todayDate, -7) : d.time <= now && d.time > now - 7 * 24 * H))
    .map((d) => findProduct(d.productId, products)).filter((p): p is Product => !!p && ingredientsOf(p).has('metamizole'));
  if (meta.length) safety.push({ key: 'metamizole', level: 'info', products: [...new Set(meta)] });

  // Pregnancy + NSAID [S MHRA 2023]
  if (lifeStage === 'pregnant' && nsaidProducts.length) safety.push({ key: 'pregnancy_nsaid', level: 'check', products: nsaidProducts });

  const today = doses.filter((d) => d.date === todayDate);
  const daysSet = new Set(doses.filter((d) => !since || d.date >= since).map((d) => d.date));

  return {
    totals,
    safety,
    countToday: today.reduce((a, d) => a + d.count, 0),
    lastToday: today[today.length - 1],
    daysWithPainkillers: daysSet.size,
  };
}
