import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { deriveKeys, generateDataKey, importRawKey, open, randomId, seal, type VaultKeys } from './crypto';
import type { Envelope } from './types';

/**
 * IndexedDB layout
 *  - records: { id, schema, iv, ct }   ← only ciphertext; id is opaque (random or HMAC)
 *  - meta:    dataKey (CryptoKey object), deviceId
 *
 * The stored CryptoKey is protected by the iPhone/iPad's own passcode-based storage encryption.
 */
interface StoredRecord {
  id: string;
  schema: number;
  iv: Uint8Array;
  ct: ArrayBuffer;
}

interface PeryoDB extends DBSchema {
  records: { key: string; value: StoredRecord };
  meta: { key: string; value: unknown };
}

const DB_NAME = 'peryo';

export class Vault {
  private constructor(
    private db: IDBPDatabase<PeryoDB>,
    public keys: VaultKeys,
    readonly deviceId: string,
  ) {}

  static async open(dbName = DB_NAME): Promise<Vault> {
    const db = await openDB<PeryoDB>(dbName, 1, {
      upgrade(db) {
        db.createObjectStore('records', { keyPath: 'id' });
        db.createObjectStore('meta');
      },
    });
    let dataKey = (await db.get('meta', 'dataKey')) as CryptoKey | undefined;
    if (!dataKey) {
      dataKey = await generateDataKey();
      await db.put('meta', dataKey, 'dataKey');
    }
    let deviceId = (await db.get('meta', 'deviceId')) as string | undefined;
    if (!deviceId) {
      deviceId = randomId();
      await db.put('meta', deviceId, 'deviceId');
    }
    return new Vault(db, await deriveKeys(dataKey), deviceId);
  }

  async put(env: Envelope): Promise<void> {
    const { iv, ct } = await seal(this.keys.dataKey, env.id, env.schema, env);
    await this.db.put('records', { id: env.id, schema: env.schema, iv, ct });
  }

  async loadAll(): Promise<Envelope[]> {
    const rows = await this.db.getAll('records');
    const out: Envelope[] = [];
    for (const row of rows) {
      try {
        out.push(await open<Envelope>(this.keys.dataKey, row.id, row.schema, row));
      } catch {
        // A record that fails authentication is skipped rather than crashing the app.
        console.warn('Skipped a record that could not be decrypted');
      }
    }
    return out;
  }

  async remove(id: string): Promise<void> {
    await this.db.delete('records', id);
  }

  /** Plain (non-secret) settings such as the sync config. */
  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.db.get('meta', key)) as T | undefined;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.db.put('meta', value, key);
  }

  async countRecords(): Promise<number> {
    return this.db.count('records');
  }

  /**
   * Pairing: adopt the data key scanned from the iPhone's QR code. This device's own (empty) data is
   * dropped first, then the iPhone's key replaces the local one so both devices share one vault.
   */
  async adoptKey(raw: Uint8Array): Promise<void> {
    const key = await importRawKey(raw);
    await this.db.clear('records');
    await this.db.put('meta', key, 'dataKey');
    this.keys = await deriveKeys(key);
  }

  /** Raw stored rows — used by tests to prove nothing is stored in the clear. */
  async rawRows(): Promise<StoredRecord[]> {
    return this.db.getAll('records');
  }

  /** Delete everything: records AND the key. Afterwards the old data is unrecoverable. */
  async wipe(): Promise<void> {
    const name = this.db.name;
    this.db.close();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve();
    });
  }
}

/** Ask Safari not to evict our storage (it favours Home Screen apps). */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
