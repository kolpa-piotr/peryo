/**
 * Talks to the AI proxy on the sync server (Cloudflare Workers AI). The request is authorised with the same
 * vault token as sync, so it only works on a paired device with sync switched on.
 *
 * Flow: facts → model → parse → check → (one retry with the problems listed) → else fixed fallback text.
 */
import { deriveSyncIdentity } from '../data/crypto';
import { WORKER_URL } from '../data/sync';
import type { BriefBody, Insight, TipBody } from '../data/types';
import type { Fact } from './facts';
import { ASK_SYSTEM, SCHEMAS, SYSTEM, userMessage, type AiKind } from './prompt';
import { ASK_FALLBACK, templateBrief, templateTip } from './templates';
import { checkBrief, checkAsk, checkTip, parseJson, type AskBody, type Checked } from './validate';

export type AiErrorCode = 'offline' | 'not_paired' | 'limit' | 'unavailable' | 'failed';
export class AiError extends Error { constructor(public code: AiErrorCode) { super(code); } }

export type Caller = (kind: AiKind, system: string, user: string, schema: object) => Promise<{ text: string; model: string }>;

export function proxyCaller(dataKey: CryptoKey): Caller {
  return async (kind, system, user, schema) => {
    if (!WORKER_URL) throw new AiError('unavailable');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new AiError('offline');
    const { vaultId, authToken } = await deriveSyncIdentity(dataKey);
    let res: Response;
    try {
      res = await fetch(`${WORKER_URL}/v1/ai/${vaultId}`, {
        method: 'POST', mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, system, user, schema }),
      });
    } catch { throw new AiError('offline'); }
    if (res.status === 401) throw new AiError('not_paired');
    if (res.status === 429) throw new AiError('limit');
    if (res.status === 503) throw new AiError('unavailable');
    if (!res.ok) throw new AiError('failed');
    return (await res.json()) as { text: string; model: string };
  };
}

async function ask<T>(call: Caller, kind: AiKind, facts: Fact[], check: (o: unknown) => Checked<T>, question?: string)
  : Promise<{ value?: T; model?: string; error?: AiErrorCode }> {
  let problems: string[] | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await call(kind, kind === 'ask' ? ASK_SYSTEM : SYSTEM, userMessage(kind, facts, question, problems), SCHEMAS[kind]);
      const c = check(parseJson(r.text));
      if (c.ok && c.value) return { value: c.value, model: r.model };
      problems = c.problems.slice(0, 6);
    } catch (e) {
      const code = e instanceof AiError ? e.code : 'failed';
      return { error: code };
    }
  }
  return { error: 'failed' };
}

export interface Made<T> { insight: Insight & { body: T }; error?: AiErrorCode }

export async function makeBrief(call: Caller | null, facts: Fact[], key: string, now = Date.now()): Promise<Made<BriefBody>> {
  const r = call ? await ask(call, 'brief', facts, (o) => checkBrief(o, facts)) : { error: undefined as AiErrorCode | undefined };
  const ai = 'value' in r && r.value;
  return {
    insight: { key, kind: 'brief', createdAt: now, source: ai ? 'ai' : 'template', model: ai ? (r as { model?: string }).model : undefined,
      body: ai ? (r as { value: BriefBody }).value : templateBrief(facts) },
    error: r.error,
  };
}

export async function makeTip(call: Caller | null, facts: Fact[], key: string, now = Date.now()): Promise<Made<TipBody>> {
  const r = call ? await ask(call, 'tip', facts, (o) => checkTip(o, facts)) : { error: undefined as AiErrorCode | undefined };
  const ai = 'value' in r && r.value;
  return {
    insight: { key, kind: 'tip', createdAt: now, source: ai ? 'ai' : 'template', model: ai ? (r as { model?: string }).model : undefined,
      body: ai ? (r as { value: TipBody }).value : templateTip(facts) },
    error: r.error,
  };
}

export async function askPeryo(call: Caller, facts: Fact[], question: string): Promise<{ answer: AskBody; ai: boolean; error?: AiErrorCode }> {
  const r = await ask(call, 'ask', facts, (o) => checkAsk(o, facts, question), question);
  if (r.value) return { answer: r.value, ai: true };
  return { answer: { answer: ASK_FALLBACK, facts: [], outOfScope: true }, ai: false, error: r.error };
}

/** One personal sentence for a "Get ready" card. The card's own items are added as facts. */
export async function makePrep(call: Caller, facts: Fact[], card: { title: string; items: { text: string }[] }, key: string, now = Date.now()): Promise<Made<TipBody> | null> {
  const extra: Fact[] = [{ id: `F${facts.length + 1}`, text: `GET READY: ${card.title}.` },
    ...card.items.map((it, i) => ({ id: `F${facts.length + 2 + i}`, text: it.text }))];
  const all = [...facts, ...extra];
  const r = await ask(call, 'prep', all, (o) => checkTip(o, all));
  if (!r.value) return null;
  return { insight: { key, kind: 'prep', createdAt: now, source: 'ai', model: r.model, body: r.value } };
}
