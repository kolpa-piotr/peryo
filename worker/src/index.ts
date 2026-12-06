/**
 * Peryo sync relay — a Cloudflare Worker in front of Workers KV.
 *
 * It stores one encrypted snapshot per vault and can't read it: the snapshot is AES-GCM ciphertext made on
 * the devices with a key the server never sees. The vault id and the auth token are derived on the devices
 * from that key with HKDF (one-way), so knowing them reveals nothing about the key.
 *
 *   GET    /v1/vault/:id   → { version, blob, at }      404 none · 410 deleted
 *   PUT    /v1/vault/:id   { version, blob }            creates on first write; 409 if version moved on
 *   DELETE /v1/vault/:id                                "Delete everything": tombstone for 30 days
 *
 * Rules: CORS only for the app's origin · Bearer token checked against a stored SHA-256 hash ·
 * at most MAX_VAULTS vaults · 4 MB cap · request bodies are never logged · no-store responses.
 *
 *   POST   /v1/ai/:id      { kind, system, user, schema }   AI proxy (phase 6)
 *
 * AI runs on Cloudflare Workers AI (models served on Cloudflare's own GPUs, "@cf/…" only): zero data
 * retention and no training on inputs per Cloudflare's Workers AI terms. Only a device that holds a vault's
 * token can use it; per-vault daily and global monthly call caps; prompts and answers are never logged.
 *
 *   PUT    /v1/widget/:id  { wid, blob }    the widget's small encrypted summary (phase 7), vault-token auth
 *   DELETE /v1/widget/:id                   widget switched off
 *   GET    /v1/w/:wid      → { blob, at }  read by the Scriptable widget. wid is a one-way hash of the widget key,
 *                                           the blob is XSalsa20-Poly1305 ciphertext only that key opens.
 */

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface AiBinding {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
}

export interface Env {
  VAULT: KV;
  ALLOWED_ORIGIN: string;
  MAX_VAULTS?: string;
  AI?: AiBinding;
  AI_MODEL?: string;
  AI_MODEL_FAST?: string;
  AI_DAILY_LIMIT?: string;
  AI_MONTHLY_LIMIT?: string;
}

// brief/tip run in the background (quality model, time doesn't matter); ask is interactive (fast model)
const AI_KINDS: Record<string, { maxTokens: number; fast: boolean }> = {
  brief: { maxTokens: 1500, fast: false },
  tip: { maxTokens: 1200, fast: false },
  prep: { maxTokens: 1200, fast: false },
  ask: { maxTokens: 1800, fast: false }, // quality over speed: the common questions are answered instantly in the app
};
const AI_MAX_BYTES = 400 * 1024;
const WIDGET_MAX_BYTES = 16 * 1024;

/** Pull the generated text out of any of the response shapes Workers AI uses. */
export function aiText(r: unknown): string {
  if (typeof r === 'string') return r;
  const o = r as Record<string, any>;
  if (typeof o?.response === 'string') return o.response;
  if (o?.response && typeof o.response === 'object') return JSON.stringify(o.response);
  const c = o?.choices?.[0]?.message?.content;
  if (typeof c === 'string') return c;
  if (Array.isArray(o?.output)) {
    const parts: string[] = [];
    for (const item of o.output) {
      if (item?.type !== 'message') continue;
      for (const ct of item.content ?? []) if (typeof ct?.text === 'string') parts.push(ct.text);
    }
    if (parts.length) return parts.join('');
  }
  if (typeof o?.output_text === 'string') return o.output_text;
  return '';
}

interface Stored {
  v: number; // version
  h: string; // sha-256 of the auth token
  blob?: string; // base64 ciphertext
  at: number;
  deleted?: boolean;
}

const MAX_BYTES = 4 * 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const TOMBSTONE_TTL = 30 * 24 * 3600;

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function cors(env: Env, origin: string | null): Record<string, string> {
  if (!origin || origin !== env.ALLOWED_ORIGIN) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}

async function registry(env: Env): Promise<string[]> {
  return JSON.parse((await env.VAULT.get('registry')) ?? '[]');
}

export async function handle(req: Request, env: Env): Promise<Response> {
  const origin = req.headers.get('Origin');
  const h = cors(env, origin);
  const url = new URL(req.url);

  if (req.method === 'OPTIONS') return new Response(null, { status: h['Access-Control-Allow-Origin'] ? 204 : 403, headers: h });
  // Browsers must come from the app; everything else is refused (the token check below still applies).
  if (origin && origin !== env.ALLOWED_ORIGIN) return json({ error: 'origin' }, 403, {});

  if (url.pathname === '/v1/health') return json({ ok: true, ai: !!env.AI }, 200, h);

  // Widget read: no token (the script has only the widget key); the id is unguessable and the blob is ciphertext
  const wr = url.pathname.match(/^\/v1\/w\/([0-9a-f]{32})$/);
  if (wr) {
    if (req.method !== 'GET') return json({ error: 'method' }, 405, h);
    const raw = await env.VAULT.get(`wd:${wr[1]}`);
    return raw ? json(JSON.parse(raw), 200, h) : json({ error: 'not_found' }, 404, h);
  }

  const ai = url.pathname.match(/^\/v1\/ai\/([^/]+)$/);
  const wd = url.pathname.match(/^\/v1\/widget\/([^/]+)$/);
  const m = ai ?? wd ?? url.pathname.match(/^\/v1\/vault\/([^/]+)$/);
  if (!m || !ID_RE.test(m[1])) return json({ error: 'not_found' }, 404, h);
  const id = m[1];
  const key = `vault:${id}`;

  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (token.length < 32 || token.length > 128) return json({ error: 'auth' }, 401, h);
  const th = await sha256Hex(token);

  const raw = await env.VAULT.get(key);
  const cur: Stored | null = raw ? JSON.parse(raw) : null;
  if (cur && !sameHex(cur.h, th)) return json({ error: 'auth' }, 401, h);

  if (wd) {
    if (!cur || cur.deleted) return json({ error: 'auth' }, 401, h);
    const prev = await env.VAULT.get(`wv:${id}`);
    if (req.method === 'DELETE') {
      if (prev) await env.VAULT.delete(`wd:${prev}`);
      await env.VAULT.delete(`wv:${id}`);
      return json({ ok: true }, 200, h);
    }
    if (req.method !== 'PUT') return json({ error: 'method' }, 405, h);
    const text = await req.text();
    if (text.length > WIDGET_MAX_BYTES) return json({ error: 'too_large' }, 413, h);
    let body: { wid?: unknown; blob?: unknown };
    try { body = JSON.parse(text); } catch { return json({ error: 'bad_request' }, 400, h); }
    if (typeof body.wid !== 'string' || !/^[0-9a-f]{32}$/.test(body.wid) || typeof body.blob !== 'string') return json({ error: 'bad_request' }, 400, h);
    if (prev && prev !== body.wid) await env.VAULT.delete(`wd:${prev}`);
    await env.VAULT.put(`wd:${body.wid}`, JSON.stringify({ blob: body.blob, at: Date.now() }));
    await env.VAULT.put(`wv:${id}`, body.wid);
    return json({ ok: true }, 200, h);
  }

  if (ai) {
    if (req.method !== 'POST') return json({ error: 'method' }, 405, h);
    // Only a paired device of an existing vault may use the AI
    if (!cur || cur.deleted) return json({ error: 'auth' }, 401, h);
    if (!env.AI) return json({ error: 'ai_unavailable' }, 503, h);
    const text = await req.text();
    if (text.length > AI_MAX_BYTES) return json({ error: 'too_large' }, 413, h);
    let body: { kind?: unknown; system?: unknown; user?: unknown; schema?: unknown };
    try { body = JSON.parse(text); } catch { return json({ error: 'bad_request' }, 400, h); }
    const kind = typeof body.kind === 'string' ? AI_KINDS[body.kind] : undefined;
    if (!kind || typeof body.system !== 'string' || typeof body.user !== 'string') return json({ error: 'bad_request' }, 400, h);

    // Caps: per vault per day, and for the whole Worker per month
    const now = new Date();
    const dayKey = `ai:d:${id}:${now.toISOString().slice(0, 10)}`;
    const monthKey = `ai:m:${now.toISOString().slice(0, 7)}`;
    const dayCount = Number((await env.VAULT.get(dayKey)) ?? '0');
    const monthCount = Number((await env.VAULT.get(monthKey)) ?? '0');
    if (dayCount >= Number(env.AI_DAILY_LIMIT ?? '20')) return json({ error: 'daily_limit' }, 429, h);
    if (monthCount >= Number(env.AI_MONTHLY_LIMIT ?? '300')) return json({ error: 'monthly_limit' }, 429, h);
    await env.VAULT.put(dayKey, String(dayCount + 1), { expirationTtl: 2 * 24 * 3600 });
    await env.VAULT.put(monthKey, String(monthCount + 1), { expirationTtl: 40 * 24 * 3600 });

    const model = kind.fast
      ? env.AI_MODEL_FAST ?? '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
      : env.AI_MODEL ?? '@cf/openai/gpt-oss-120b';
    if (!model.startsWith('@cf/')) return json({ error: 'model' }, 500, h); // Cloudflare-hosted models only
    const messages = [{ role: 'system', content: body.system }, { role: 'user', content: body.user }];
    let out = '';
    try {
      // Strict JSON mode makes the fast model terse and odd, so it gets plain instructions + our parser instead
      const withSchema = body.schema && typeof body.schema === 'object' && !kind.fast
        ? { response_format: { type: 'json_schema', json_schema: body.schema } } : {};
      out = aiText(await env.AI.run(model, { messages, max_tokens: kind.maxTokens, ...withSchema }));
    } catch {
      // Some models reject a schema they can't meet — ask again for plain JSON text
      try { out = aiText(await env.AI.run(model, { messages, max_tokens: kind.maxTokens })); } catch { out = ''; }
    }
    if (!out) return json({ error: 'ai_failed' }, 502, h);
    return json({ text: out, model }, 200, h);
  }

  if (req.method === 'GET') {
    if (!cur) return json({ error: 'not_found' }, 404, h);
    if (cur.deleted) return json({ error: 'deleted' }, 410, h);
    return json({ version: cur.v, blob: cur.blob, at: cur.at }, 200, h);
  }

  if (req.method === 'PUT') {
    const len = Number(req.headers.get('Content-Length') ?? '0');
    if (len > MAX_BYTES) return json({ error: 'too_large' }, 413, h);
    const text = await req.text();
    if (text.length > MAX_BYTES) return json({ error: 'too_large' }, 413, h);
    let body: { version?: unknown; blob?: unknown };
    try { body = JSON.parse(text); } catch { return json({ error: 'bad_request' }, 400, h); }
    if (typeof body.blob !== 'string' || typeof body.version !== 'number') return json({ error: 'bad_request' }, 400, h);

    if (cur?.deleted) return json({ error: 'deleted' }, 410, h);
    if (!cur) {
      const reg = await registry(env);
      const max = Number(env.MAX_VAULTS ?? '2');
      if (!reg.includes(id) && reg.length >= max) return json({ error: 'full' }, 403, h);
      if (body.version !== 0) return json({ error: 'conflict', version: 0 }, 409, h);
      if (!reg.includes(id)) await env.VAULT.put('registry', JSON.stringify([...reg, id]));
    } else if (body.version !== cur.v) {
      return json({ error: 'conflict', version: cur.v }, 409, h);
    }
    const next: Stored = { v: (cur?.v ?? 0) + 1, h: th, blob: body.blob, at: Date.now() };
    await env.VAULT.put(key, JSON.stringify(next));
    return json({ version: next.v }, 200, h);
  }

  if (req.method === 'DELETE') {
    if (!cur) return json({ ok: true }, 200, h);
    await env.VAULT.put(key, JSON.stringify({ v: cur.v + 1, h: th, at: Date.now(), deleted: true } satisfies Stored), { expirationTtl: TOMBSTONE_TTL });
    const wid = await env.VAULT.get(`wv:${id}`);
    if (wid) { await env.VAULT.delete(`wd:${wid}`); await env.VAULT.delete(`wv:${id}`); }
    const reg = await registry(env);
    await env.VAULT.put('registry', JSON.stringify(reg.filter((x) => x !== id)));
    return json({ ok: true }, 200, h);
  }

  return json({ error: 'method' }, 405, h);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env);
    } catch {
      // Never echo request content in errors or logs.
      return json({ error: 'server' }, 500, cors(env, req.headers.get('Origin')));
    }
  },
};
