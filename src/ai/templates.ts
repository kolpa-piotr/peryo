/** Fixed fallback text, built from the same facts, for when the AI is off, unreachable or fails the checks. */
import type { BriefBody, TipBody } from '../data/types';
import type { Fact } from './facts';

const find = (facts: Fact[], re: RegExp) => facts.filter((f) => re.test(f.text));
const item = (f: Fact) => ({ text: f.text, facts: [f.id] });

export function templateBrief(facts: Fact[]): BriefBody {
  const next = find(facts, /^Your (next period|period is \d)/)[0];
  const tough = find(facts, /usually tougher/)[0];
  const easy = find(facts, /usually easier/)[0];
  const f = tough ?? easy ?? next ?? facts[0];
  return {
    headline: tough ? 'A tougher stretch is coming' : easy ? 'Easier days ahead' : 'Your cycle at a glance',
    text: f?.text ?? 'Keep logging — Peryo learns your cycle as you go.',
    facts: f ? [f.id] : [],
  };
}

export function templateTip(facts: Fact[]): TipBody {
  const f = find(facts, /^(Today|Tomorrow), going by|usually (tougher|easier)\.?|usually tougher,/)[0]
    ?? find(facts, /^Your (next period|period is \d)/)[0];
  return f ? item(f) : { text: 'Check in daily and Peryo will learn which days tend to be easier or tougher for you.', facts: [] };
}

export const ASK_FALLBACK = 'Peryo couldn’t answer that reliably from your logs. Try asking about your cycle, your symptoms or the coming weeks.';
