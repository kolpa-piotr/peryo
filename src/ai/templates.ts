/** Fixed fallback text, built from the same facts, for when the AI is off, unreachable or fails the checks. */
import type { AnalysisBody, TipBody } from '../data/types';
import type { Fact } from './facts';

const find = (facts: Fact[], re: RegExp) => facts.filter((f) => re.test(f.text));
const item = (f: Fact) => ({ text: f.text, facts: [f.id] });

export function templateAnalysis(facts: Fact[]): AnalysisBody {
  const summary = [...find(facts, /^You’re on day/), ...find(facts, /^Your (next period|period is \d)/)].map((f) => f.text).join(' ');
  const points = [...find(facts, /before your period in /), ...find(facts, /^Cramps are usually worst/), ...find(facts, /^You log .* most often/)]
    .slice(0, 4).map(item);
  const forecast = [...find(facts, /are usually (tougher|easier)|is usually (tougher|easier)/).slice(0, 2), ...find(facts, /^After that, periods/)].map((f) => f.text).join(' ');
  const tryThis = find(facts, /usually helped with cramps/).filter((f) => !/painkiller/.test(f.text)).slice(0, 3)
    .map((f) => ({ text: f.text.replace(/ usually helped with cramps.*$/, ' usually helped with your cramps — worth keeping ready for the first days of your period.'), facts: [f.id] }));
  return {
    headline: 'Your cycle at a glance',
    summary: summary || (facts[0]?.text ?? 'Keep logging — your overview fills in as Peryo learns your cycle.'),
    points: points.length ? points : find(facts, /^Your cycle is most likely/).map(item),
    forecast: forecast || 'Log a few more cycles with check-ins and Peryo can tell you which days tend to be easier or tougher.',
    tryThis,
  };
}

export function templateTip(facts: Fact[]): TipBody {
  const f = find(facts, /^(Today|Tomorrow), going by|usually (tougher|easier)\.?|usually tougher,/)[0];
  return f ? item(f) : { text: 'Nothing stands out for the next few days in your past cycles. Daily check-ins make this tip sharper.', facts: [] };
}

export const ASK_FALLBACK = 'Peryo couldn’t answer that reliably from your logs. Try asking about your cycle, your symptoms or the coming weeks.';
