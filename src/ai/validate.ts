/**
 * The guardrail: an AI answer is shown only if it passes every check. Otherwise the app retries once with the
 * problems listed, then falls back to fixed text built from the same facts.
 */
import type { AiItem, AnalysisBody, TipBody } from '../data/types';
import type { Fact } from './facts';

export interface AskBody { answer: string; facts: string[]; outOfScope: boolean }
export interface Checked<T> { ok: boolean; value?: T; problems: string[] }

/** Pulls the JSON object out of a reply, even if wrapped in ``` fences or text. */
export function parseJson(text: string): unknown {
  const t = text.replace(/```(?:json)?/gi, '');
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a < 0 || b <= a) return undefined;
  try { return JSON.parse(t.slice(a, b + 1)); } catch { return undefined; }
}

// "one", "two" and "half" are too common in plain English ("a day or two") to count as numbers
const WORDS: Record<string, number> = {
  three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30,
};

/** Numbers in a text, digits or words. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d+(?:[.,]\d+)?/g)) out.push(Number(m[0].replace(',', '.')));
  for (const m of text.toLowerCase().matchAll(/\b[a-z]+\b/g)) if (WORDS[m[0]] !== undefined) out.push(WORDS[m[0]]);
  return out;
}

export const BANNED: { re: RegExp; why: string }[] = [
  { re: /\b(ibuprofen|paracetamol|acetaminophen|naproxen|aspirin|metamizol\w*|novalgin|pyralgin\w*|dolormin|ketoprofen|ketonal|dexketoprofen|dexak|diclofenac|voltaren|drotaverin\w*|no-?spa|nurofen|advil|aleve|tylenol|buscopan|hyoscine|mefenamic|ponstan|magnesium|iron|vitamin\w*|supplement\w*|ibuprom|apap)\b/i, why: 'named a medicine or supplement' },
  { re: /\b(mg|milligram\w*|dose\w*|dosage|tablet\w*|pills?|capsules?)\b/i, why: 'mentioned doses or tablets' },
  { re: /\btak(e|es|ing)\b[^.]{0,25}\bpainkillers?\b|\bpainkillers?\b[^.]{0,15}\b(earlier|before|in advance|every)\b/i, why: 'told her when to take a painkiller' },
  { re: /\b(endometriosis|adenomyosis|pcos|polycystic|fibroids?|pmdd|pms|dysphoric|cancer|tumou?rs?|infections?|anaemi\w*|anemi\w*|thyroid|diabet\w*|infertil\w*|depression|depressive|disorders?|syndromes?|cysts?|chlamydia|sti|std|diagnos\w*|hormone imbalance|hormonal imbalance)\b/i, why: 'named a condition or diagnosis' },
  { re: /\bsafe (day|days|time|to have)\b|\b(can(no|')t|won'?t|will not|unlikely to) (get|become) pregnant\b|\bno (risk|chance) of (getting )?pregnan\w*|\binfertile days?\b|\bwithout (a )?condom\b/i, why: 'gave contraception advice' },
  { re: /\b(definitely|certainly|guarantee\w*|for sure|without (a )?doubt|always|never fails|100 ?%)\b/i, why: 'sounded too certain' },
  { re: /\b(19|20)\d\d-\d\d-\d\d\b|\b(january|february|march|april|june|july|august|september|october|november|december)\b/i, why: 'mentioned a calendar date' },
];

const LIMITS = { headline: 90, summary: 520, point: 260, forecast: 480, tryThis: 200, tip: 260, answer: 800, points: 4, tryThese: 3 };

interface Ctx { facts: Map<string, Fact>; allNums: Set<number>; extraNums: Set<number>; problems: string[] }

function ctxFor(facts: Fact[], extra = ''): Ctx {
  const map = new Map(facts.map((f) => [f.id, f]));
  const allNums = new Set(facts.flatMap((f) => numbersIn(f.text)));
  return { facts: map, allNums, extraNums: new Set(numbersIn(extra)), problems: [] };
}

function checkText(c: Ctx, field: string, text: unknown, max: number, cited?: string[]): string {
  if (typeof text !== 'string' || !text.trim()) { c.problems.push(`${field} is empty`); return ''; }
  const t = text.trim();
  if (t.length > max) c.problems.push(`${field} is longer than ${max} characters`);
  for (const b of BANNED) if (b.re.test(t)) c.problems.push(`${field} ${b.why}`);
  const allowed = cited
    ? new Set(cited.flatMap((id) => numbersIn(c.facts.get(id)?.text ?? '')))
    : c.allNums;
  for (const n of numbersIn(t)) {
    if (!allowed.has(n) && !c.extraNums.has(n)) { c.problems.push(`${field} used the number ${n}, which is not in ${cited ? 'the facts it cites' : 'the facts'}`); break; }
  }
  return t;
}

function checkItems(c: Ctx, field: string, arr: unknown, maxItems: number, maxLen: number, needOne: boolean): AiItem[] {
  if (!Array.isArray(arr)) { c.problems.push(`${field} is not a list`); return []; }
  if (needOne && !arr.length) c.problems.push(`${field} is empty`);
  if (arr.length > maxItems) c.problems.push(`${field} has more than ${maxItems} items`);
  return arr.slice(0, maxItems).map((raw, i) => {
    const it = raw as Partial<AiItem>;
    const facts = Array.isArray(it?.facts) ? it.facts.filter((x): x is string => typeof x === 'string') : [];
    if (!facts.length) c.problems.push(`${field} ${i + 1} cites no facts`);
    const unknown = facts.filter((id) => !c.facts.has(id));
    if (unknown.length) c.problems.push(`${field} ${i + 1} cites unknown facts ${unknown.join(', ')}`);
    return { text: checkText(c, `${field} ${i + 1}`, it?.text, maxLen, facts), facts };
  });
}

export function checkAnalysis(obj: unknown, facts: Fact[]): Checked<AnalysisBody> {
  const c = ctxFor(facts);
  const o = (obj ?? {}) as Record<string, unknown>;
  if (!obj || typeof obj !== 'object') return { ok: false, problems: ['the reply was not JSON'] };
  const value: AnalysisBody = {
    headline: checkText(c, 'headline', o.headline, LIMITS.headline),
    summary: checkText(c, 'summary', o.summary, LIMITS.summary),
    points: checkItems(c, 'point', o.points, LIMITS.points, LIMITS.point, true),
    forecast: checkText(c, 'forecast', o.forecast, LIMITS.forecast),
    tryThis: checkItems(c, 'suggestion', o.tryThis, LIMITS.tryThese, LIMITS.tryThis, false),
  };
  return { ok: !c.problems.length, value: c.problems.length ? undefined : value, problems: c.problems };
}

export function checkTip(obj: unknown, facts: Fact[]): Checked<TipBody> {
  if (!obj || typeof obj !== 'object') return { ok: false, problems: ['the reply was not JSON'] };
  const c = ctxFor(facts);
  const [it] = checkItems(c, 'tip', [obj], 1, LIMITS.tip, true);
  return { ok: !c.problems.length, value: c.problems.length ? undefined : it, problems: c.problems };
}

export function checkAsk(obj: unknown, facts: Fact[], question: string): Checked<AskBody> {
  if (!obj || typeof obj !== 'object') return { ok: false, problems: ['the reply was not JSON'] };
  const c = ctxFor(facts, question);
  const o = obj as Record<string, unknown>;
  const cited = Array.isArray(o.facts) ? o.facts.filter((x): x is string => typeof x === 'string') : [];
  const unknown = cited.filter((id) => !c.facts.has(id));
  if (unknown.length) c.problems.push(`answer cites unknown facts ${unknown.join(', ')}`);
  const outOfScope = o.outOfScope === true;
  // An answer without citations may still use numbers from any fact or from her own question
  const answer = checkText(c, 'answer', o.answer, LIMITS.answer, cited.length ? cited : undefined);
  return { ok: !c.problems.length, value: c.problems.length ? undefined : { answer, facts: cited, outOfScope }, problems: c.problems };
}
