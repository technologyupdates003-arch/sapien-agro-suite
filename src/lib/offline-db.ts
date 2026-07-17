import { openDB, type DBSchema, type IDBPDatabase } from "idb";

/**
 * Local IndexedDB used to cache reference data (products/customers/…)
 * so the POS terminal can still render when offline, and to queue
 * pending sales and pending customers for background sync.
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
  pending_customers: {
    key: string;
    value: {
      id: string; // temp OFFLINE-CUST-...
      data: {
        name: string;
        phone: string | null;
        credit_limit: number;
      };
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
    dbPromise = openDB<SapienDB>("sapien-offline", 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("cache")) {
          db.createObjectStore("cache", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("pending_sales")) {
          const store = db.createObjectStore("pending_sales", { keyPath: "id" });
          store.createIndex("by-created", "created_at");
        }
        if (!db.objectStoreNames.contains("pending_customers")) {
          const store = db.createObjectStore("pending_customers", { keyPath: "id" });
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
    const s = await db.count("pending_sales");
    const c = await db.count("pending_customers");
    return s + c;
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

// ---------- Pending customers ----------

export interface PendingCustomer {
  id: string;
  data: { name: string; phone: string | null; credit_limit: number };
  created_at: number;
  attempts: number;
  last_error?: string;
}

export async function enqueuePendingCustomer(data: {
  name: string;
  phone: string | null;
  credit_limit: number;
}): Promise<string> {
  const db = await getDb();
  const id = `OFFLINE-CUST-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  await db.put("pending_customers", { id, data, created_at: Date.now(), attempts: 0 });
  return id;
}

export async function listPendingCustomers(): Promise<PendingCustomer[]> {
  try {
    const db = await getDb();
    return await db.getAllFromIndex("pending_customers", "by-created");
  } catch {
    return [];
  }
}

export async function removePendingCustomer(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("pending_customers", id);
}

export async function markPendingCustomerError(id: string, error: string): Promise<void> {
  const db = await getDb();
  const row = await db.get("pending_customers", id);
  if (!row) return;
  await db.put("pending_customers", { ...row, attempts: row.attempts + 1, last_error: error });
}

/**
 * Append an offline-created customer into the cached customers_min list
 * so the CustomerPicker can show it right away.
 */
export async function appendCachedCustomer(row: {
  id: string;
  name: string;
  phone?: string | null;
  current_balance?: number;
  credit_limit?: number;
}): Promise<void> {
  const key = "customers_min";
  const existing = (await cacheGet<Array<Record<string, unknown>>>(key)) ?? [];
  const next = [
    ...existing,
    {
      id: row.id,
      name: row.name,
      phone: row.phone ?? null,
      current_balance: row.current_balance ?? 0,
      credit_limit: row.credit_limit ?? 0,
    },
  ];
  await cacheSet(key, next);
}
