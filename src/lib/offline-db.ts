import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/**
 * Local IndexedDB used to cache reference data (products/customers/…)
 * so the POS terminal can still render when offline, and (in a later
 * phase) to queue pending sales for background sync.
 */

interface CachedBlob<T> {
  key: string;
  value: T;
  updated_at: number;
}

interface SapienDB extends DBSchema {
  cache: {
    key: string;
    value: CachedBlob<unknown>;
  };
  pending_sales: {
    key: string;
    value: {
      id: string;
      payload: unknown;
      created_at: number;
      attempts: number;
      last_error?: string;
    };
    indexes: { "by-created": number };
  };
}

let dbPromise: Promise<IDBPDatabase<SapienDB>> | null = null;

function getDb() {
  if (typeof window === "undefined") throw new Error("offline-db is client-only");
  if (!dbPromise) {
    dbPromise = openDB<SapienDB>("sapien-offline", 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("cache")) {
          db.createObjectStore("cache", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("pending_sales")) {
          const store = db.createObjectStore("pending_sales", { keyPath: "id" });
          store.createIndex("by-created", "created_at");
        }
      },
    });
  }
  return dbPromise;
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  try {
    const db = await getDb();
    await db.put("cache", { key, value, updated_at: Date.now() });
  } catch (err) {
    console.warn("[offline] cache set failed", key, err);
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const db = await getDb();
    const row = await db.get("cache", key);
    return (row?.value as T) ?? null;
  } catch (err) {
    console.warn("[offline] cache get failed", key, err);
    return null;
  }
}

export async function cacheGetWithMeta<T>(
  key: string,
): Promise<{ value: T; updated_at: number } | null> {
  try {
    const db = await getDb();
    const row = await db.get("cache", key);
    if (!row) return null;
    return { value: row.value as T, updated_at: row.updated_at };
  } catch {
    return null;
  }
}

export interface PendingSale {
  id: string;
  payload: unknown;
  created_at: number;
  attempts: number;
  last_error?: string;
}

export async function pendingSalesCount(): Promise<number> {
  try {
    const db = await getDb();
    return await db.count("pending_sales");
  } catch {
    return 0;
  }
}

export async function enqueuePendingSale(payload: unknown): Promise<string> {
  const db = await getDb();
  const id = `OFFLINE-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  await db.put("pending_sales", { id, payload, created_at: Date.now(), attempts: 0 });
  return id;
}

export async function listPendingSales(): Promise<PendingSale[]> {
  try {
    const db = await getDb();
    return await db.getAllFromIndex("pending_sales", "by-created");
  } catch {
    return [];
  }
}

export async function removePendingSale(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("pending_sales", id);
}

export async function markPendingSaleError(id: string, error: string): Promise<void> {
  const db = await getDb();
  const row = await db.get("pending_sales", id);
  if (!row) return;
  await db.put("pending_sales", { ...row, attempts: row.attempts + 1, last_error: error });
}
