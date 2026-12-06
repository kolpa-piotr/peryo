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

describe('AI proxy', () => {
  const withAI = (reply: unknown | ((input: Record<string, unknown>) => unknown)) => {
    const env = fakeEnv();
    const calls: Record<string, unknown>[] = [];
    env.AI = {
      async run(_model, input) {
        calls.push(input);
        if (typeof reply === 'function') return (reply as (i: Record<string, unknown>) => unknown)(input);
        return reply;
      },
    };
    return { env, calls };
  };
  const body = { kind: 'brief', system: 'sys', user: 'facts', schema: { type: 'object' } };

  it('only works for an existing vault with the right token', async () => {
    const { env } = withAI({ response: '{"ok":true}' });
    const r = await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env);
    expect(r.status).toBe(401);
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    const ok = await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ text: '{"ok":true}', model: '@cf/openai/gpt-oss-120b' });
  });

  it('sends the schema, and retries without it if the model refuses', async () => {
    let first = true;
    const { env, calls } = withAI(() => { if (first) { first = false; throw new Error('schema'); } return { choices: [{ message: { content: '{"a":1}' } }] }; });
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    const r = await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env);
    expect((await r.json()).text).toBe('{"a":1}');
    expect(calls[0].response_format).toBeDefined();
    expect(calls[1].response_format).toBeUndefined();
  });

  it('Ask Peryo uses the main model with JSON mode (common questions are answered in the app)', async () => {
    const { env, calls } = withAI({ response: '{"answer":"a","facts":[],"outOfScope":false}' });
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    const r = await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body: { ...body, kind: 'ask' } }), env);
    expect((await r.json()).model).toBe('@cf/openai/gpt-oss-120b');
    expect(calls[0].response_format).toBeDefined();
  });

  it('enforces the daily cap per vault', async () => {
    const { env } = withAI({ response: '{}' });
    env.AI_DAILY_LIMIT = '2';
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    for (let i = 0; i < 2; i++) expect((await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env)).status).toBe(200);
    expect((await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env)).status).toBe(429);
  });

  it('refuses unknown kinds and non-Cloudflare models', async () => {
    const { env } = withAI({ response: '{}' });
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    expect((await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body: { ...body, kind: 'chat' } }), env)).status).toBe(400);
    env.AI_MODEL = 'openai/gpt-5';
    expect((await handle(req('POST', `/v1/ai/${ID}`, { token: TOKEN, body }), env)).status).toBe(500);
  });

  it('reads every response shape', async () => {
    const { aiText } = await import('./src/index');
    expect(aiText({ response: 'a' })).toBe('a');
    expect(aiText({ response: { x: 1 } })).toBe('{"x":1}');
    expect(aiText({ choices: [{ message: { content: 'b' } }] })).toBe('b');
    expect(aiText({ output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'c' }] }] })).toBe('c');
  });
});

describe('widget relay', () => {
  const WID = 'a'.repeat(32);
  const put = (env: ReturnType<typeof fakeEnv>, body: unknown) => handle(req('PUT', `/v1/widget/${ID}`, { token: TOKEN, body }), env);

  it('stores the encrypted blob for an existing vault and serves it by widget id', async () => {
    const env = fakeEnv();
    expect((await put(env, { wid: WID, blob: 'x' })).status).toBe(401);
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    expect((await put(env, { wid: WID, blob: 'cipher' })).status).toBe(200);
    const r = await handle(req('GET', `/v1/w/${WID}`, {}), env);
    expect((await r.json()).blob).toBe('cipher');
    expect((await handle(req('GET', `/v1/w/${'b'.repeat(32)}`, {}), env)).status).toBe(404);
  });

  it('a new widget key replaces the old blob; switching off and deleting the vault remove it', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    await put(env, { wid: WID, blob: 'one' });
    await put(env, { wid: 'c'.repeat(32), blob: 'two' });
    expect((await handle(req('GET', `/v1/w/${WID}`, {}), env)).status).toBe(404);
    await handle(req('DELETE', `/v1/widget/${ID}`, { token: TOKEN }), env);
    expect((await handle(req('GET', `/v1/w/${'c'.repeat(32)}`, {}), env)).status).toBe(404);
    await put(env, { wid: WID, blob: 'three' });
    await handle(req('DELETE', `/v1/vault/${ID}`, { token: TOKEN }), env);
    expect((await handle(req('GET', `/v1/w/${WID}`, {}), env)).status).toBe(404);
  });

  it('rejects bad ids and oversized blobs', async () => {
    const env = fakeEnv();
    await handle(req('PUT', `/v1/vault/${ID}`, { token: TOKEN, body: { version: 0, blob: 'a' } }), env);
    expect((await put(env, { wid: 'nothex', blob: 'x' })).status).toBe(400);
    expect((await put(env, { wid: WID, blob: 'x'.repeat(20000) })).status).toBe(413);
  });
});
