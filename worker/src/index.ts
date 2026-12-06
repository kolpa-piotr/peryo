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
 * Phase 6 adds the AI proxy and phase 7 the widget blob to this same Worker.
 */

export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface Env {
  VAULT: KV;
  ALLOWED_ORIGIN: string;
  MAX_VAULTS?: string;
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
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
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

  if (url.pathname === '/v1/health') return json({ ok: true }, 200, h);

  const m = url.pathname.match(/^\/v1\/vault\/([^/]+)$/);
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
