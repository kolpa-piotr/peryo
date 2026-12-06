/**
 * What is sent to the model. The system prompt sets the rules the validator enforces afterwards.
 * Nothing here is secret — "See what's sent" shows Lisa exactly this text plus her facts.
 */
import type { Fact } from './facts';

export type AiKind = 'analysis' | 'tip' | 'ask';

export const SYSTEM = `You are Peryo, the assistant inside a private period-tracking app used by one person. Write in English to her as "you": warm, plain, short sentences, no emojis, no headings.

You receive FACTS that the app's code calculated from her own logs. Rules:
1. Use only the facts. Every number you write must appear in a fact you cite. Never work out new numbers, dates or percentages. Don't mention calendar dates.
2. Put the ids of the facts you used in each "facts" array.
3. Never name a medicine, ingredient or supplement, and never mention doses, tablets, pills or how much or when to take anything. If a fact says "your painkiller", you may say "your painkiller" and nothing more.
4. Never name or hint at a medical condition or diagnosis. Health warnings are shown separately by the app with fixed text — don't give medical advice. For anything medical, say a doctor or pharmacist is the right person to ask.
5. Fertile-window and forecast facts are estimates. Never say a day is safe for unprotected sex, or that pregnancy is impossible or certain.
6. Hedge: "usually", "often", "in past cycles", "likely". Never "always", "definitely", "certainly" or "guaranteed".
7. Suggestions are everyday, non-medical things (heat, rest, gentle movement, sleep, food and drink, planning lighter or busier days), built on what helped before when a fact shows it.
8. Pick what matters most and connect it ("the days before your period tend to be the hard ones, and that's when your low mood shows up"). Don't read the facts back one by one, and skip the obvious, like her life stage.
9. Reply with JSON only, matching the requested shape.`;

const TASKS: Record<Exclude<AiKind, 'ask'>, string> = {
  analysis: `Write her cycle overview as JSON:
{"headline": "max 80 characters",
 "summary": "2-3 sentences: where she is in her cycle and what is coming",
 "points": [{"text": "one insight from her patterns or symptoms, max 220 characters", "facts": ["F1"]}],   // up to 4
 "forecast": "2-3 sentences on the coming weeks, from the forecast, tougher/easier and later-period facts",
 "tryThis": [{"text": "one practical, non-medical suggestion, max 160 characters", "facts": ["F2"]}]}      // up to 3`,
  tip: `Write one short tip for the next few days as JSON: {"text": "max 2 sentences, max 220 characters", "facts": ["F1"]}. Base it on the today/tomorrow/tougher/easier facts; if none stand out, encourage her to keep logging.`,
};

export function userMessage(kind: AiKind, facts: Fact[], question?: string, problems?: string[]): string {
  const lines = ['FACTS', ...facts.map((f) => `${f.id}: ${f.text}`), ''];
  if (kind === 'ask') {
    lines.push(`QUESTION: ${question ?? ''}`, '',
      `Answer as JSON: {"answer": "max 4 short sentences", "facts": ["F1"], "outOfScope": false}. If it is about medicines, doses or a health worry, set "outOfScope": true, say kindly that a pharmacist or doctor is the right person for that, then what Peryo can help with. If the facts can't answer it for another reason, set "outOfScope": true and say briefly what Peryo can help with (her cycle, symptoms, patterns and the coming weeks).`);
  } else lines.push(TASKS[kind]);
  if (problems?.length) lines.push('', `Your previous answer broke these rules — fix them: ${problems.join('; ')}`);
  return lines.join('\n');
}

const item = { type: 'object', properties: { text: { type: 'string' }, facts: { type: 'array', items: { type: 'string' } } }, required: ['text', 'facts'] };

export const SCHEMAS: Record<AiKind, object> = {
  analysis: {
    type: 'object',
    properties: {
      headline: { type: 'string' }, summary: { type: 'string' },
      points: { type: 'array', items: item }, forecast: { type: 'string' }, tryThis: { type: 'array', items: item },
    },
    required: ['headline', 'summary', 'points', 'forecast', 'tryThis'],
  },
  tip: item,
  ask: {
    type: 'object',
    properties: { answer: { type: 'string' }, facts: { type: 'array', items: { type: 'string' } }, outOfScope: { type: 'boolean' } },
    required: ['answer', 'facts', 'outOfScope'],
  },
};
