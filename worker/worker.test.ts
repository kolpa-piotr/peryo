import { describe, expect, it } from 'vitest';
import { handle, type Env, type KV } from './src/index';

function fakeEnv(): Env & { store: Map<string, string> } {
  const store = new Map<string, string>();
  const kv: KV = {
    async get(k) { return store.get(k) ?? null; },
    async put(k, v) { store.set(k, v); },
    async delete(k) { store.delete(k); },
  };
  return { VAULT: kv, ALLOWED_ORIGIN: 'https://kolpa-piotr.github.io', MAX_VAULTS: '2', store };
}

const ORIGIN = 'https://kolpa-piotr.github.io';
const ID = 'vaultAAAAAAAAAAAAAAAAA';
const TOKEN = 'tok_' + 'x'.repeat(40);
const req = (method: string, path: string, opts: { token?: string; body?: unknown; origin?: string | null } = {}) => {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.Origin = opts.origin ?? ORIGIN;
  if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
  return new Request(`https://peryo-sync.example.workers.dev${path}`, {
    method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
};

describe('sync relay', () => {
  it('creates a vault on the first PUT and returns it on GET', async () => {
    const env = fakeEnv();
    const put = await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'abc' } }), env);
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ version: 1 });
    const get = await handle(req('GET', `/v1/vault/${ID}`, { token: TOKEN }), env);
    expect((await get.json()).blob).toBe('abc');
    expect(get.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect(get.headers.get('Cache-Control')).toBe('no-store');
  });

  it('stores only a hash of the token, never the token', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'abc' } }), env);
    expect([...env.store.values()].join()).not.toContain(TOKEN);
  });

  it('rejects a wrong token', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'abc' } }), env);
    const r = await handle(req('GET', `/v1/vault/${ID}`, { token: 'tok_' + 'y'.repeat(40) }), env);
    expect(r.status).toBe(401);
  });

  it('refuses other browser origins', async () => {
    const env = fakeEnv();
    const r = await handle(req('GET', `/v1/vault/${ID}`, { token: TOKEN, origin: 'https://evil.example' }), env);
    expect(r.status).toBe(403);
    const pre = await handle(req('OPTIONS', `/v1/vault/${ID}`, { origin: 'https://evil.example' }), env);
    expect(pre.status).toBe(403);
  });

  it('version check: a stale write gets 409 with the current version', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 1, blob: 'b' } }), env);
    const r = await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 1, blob: 'c' } }), env);
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: 'conflict', version: 2 });
  });

  it('caps the number of vaults', async () => {
    const env = fakeEnv();
    for (const id of ['vault1AAAAAAAAAAAAAAAA', 'vault2AAAAAAAAAAAAAAAA']) {
      expect((await handle(req('PUT', `/v1/vault/${id}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env)).status).toBe(200);
    }
    const r = await handle(req('PUT', '/v1/vault/vault3AAAAAAAAAAAAAAAA', { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    expect(r.status).toBe(403);
  });

  it('delete leaves a tombstone (410) and frees the slot', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    expect((await handle(req('DELETE', `/v1/vault/${ID}`, { token: TOKEN }), env)).status).toBe(200);
    expect((await handle(req('GET', `/v1/vault/${ID}`, { token: TOKEN }), env)).status).toBe(410);
    expect(JSON.parse(env.store.get('registry')!)).toEqual([]);
    expect(env.store.get(`vault:${ID}`)).not.toContain('"blob"');
  });

  it('rejects bad ids, missing tokens and oversized bodies', async () => {
    const env = fakeEnv();
    expect((await handle(req('GET', '/v1/vault/short', { token: TOKEN }), env)).status).toBe(404);
    expect((await handle(req('GET', `/v1/vault/${ID}`), env)).status).toBe(401);
    const big = await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'x'.repeat(4 * 1024 * 1024 + 10) } }), env);
    expect(big.status).toBe(413);
  });
});
