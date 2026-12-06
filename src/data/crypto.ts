/**
 * Peryo encryption (Web Crypto only — no third-party crypto library).
 *
 * - One random 256-bit data key per vault. It is never typed or remembered by anyone.
 *   It stays extractable because phase 5 shows it once, briefly, as the pairing QR code.
 * - Records: AES-GCM-256, a fresh 12-byte IV for every write, and "peryo:v<schema>:<id>"
 *   as additional authenticated data so a blob can't be swapped onto another record id.
 * - Record ids for "natural keys" (a day, the profile) are an HMAC of that key, so both
 *   paired devices get the same id without the date ever being stored in the clear.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export interface VaultKeys {
  /** AES-GCM key used for every record */
  dataKey: CryptoKey;
  /** HMAC-SHA256 key derived from the data key, used for deterministic record ids */
  idKey: CryptoKey;
}

export async function generateDataKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function exportRawKey(key: CryptoKey): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.exportKey('raw', key));
}

export async function importRawKey(raw: Uint8Array): Promise<CryptoKey> {
  if (raw.byteLength !== 32) throw new Error('Data key must be 32 bytes');
  return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}

/** Derive the separate HMAC id key from the data key with HKDF, so one secret never does two jobs. */
export async function deriveKeys(dataKey: CryptoKey): Promise<VaultKeys> {
  const raw = await exportRawKey(dataKey);
  const hkdf = await crypto.subtle.importKey('raw', raw as BufferSource, 'HKDF', false, ['deriveKey']);
  raw.fill(0);
  const idKey = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: enc.encode('peryo-ids') as BufferSource, info: enc.encode('record-id v1') as BufferSource },
    hkdf,
    { name: 'HMAC', hash: 'SHA-256', length: 256 },
    false,
    ['sign'],
  );
  return { dataKey, idKey };
}

function aad(id: string, schema: number): Uint8Array {
  return enc.encode(`peryo:v${schema}:${id}`);
}

export interface Sealed {
  iv: Uint8Array;
  ct: ArrayBuffer;
}

export async function seal(key: CryptoKey, id: string, schema: number, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad(id, schema) as BufferSource },
    key,
    enc.encode(JSON.stringify(value)) as BufferSource,
  );
  return { iv, ct };
}

export async function open<T>(key: CryptoKey, id: string, schema: number, sealed: Sealed): Promise<T> {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: sealed.iv as BufferSource, additionalData: aad(id, schema) as BufferSource },
    key,
    sealed.ct,
  );
  return JSON.parse(dec.decode(pt)) as T;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Deterministic, opaque id for a natural key like "day:2026-12-06". */
export async function naturalId(idKey: CryptoKey, naturalKey: string): Promise<string> {
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', idKey, enc.encode(naturalKey) as BufferSource));
  return 'n_' + b64url(mac.slice(0, 18));
}

export function randomId(): string {
  return 'r_' + b64url(crypto.getRandomValues(new Uint8Array(18)));
}
