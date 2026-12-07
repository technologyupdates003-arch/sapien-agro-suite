import type { Queryable } from "./mariadb";
import { quoteIdent } from "./mariadb";

export interface SupabaseConfig {
  url: string;
  serviceKey: string;
  pageSize?: number;
  fetcher?: typeof fetch;
}

type Row = Record<string, unknown>;

const IDENTIFIER = /^[a-z][a-z0-9_]{0,63}$/;
const UPSERT_CHUNK_SIZE = 500;

export function assertSafeIdentifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Unsafe table/column identifier: ${name}`);
  return name;
}

export interface SyncBatch {
  rows: Row[];
  cursorOut: string | null;
  hasMore: boolean;
}

/** Any paginated read-only row source the sync engine can pull from. */
export interface RowSource {
  fetchBatch(table: string, cursor: string | null, limit: number): Promise<SyncBatch>;
}

export class SupabaseRestClient implements RowSource {
  private readonly baseUrl: string;
  private readonly key: string;
  private readonly fetcher: typeof fetch;
  readonly pageSize: number;

  constructor(config: SupabaseConfig) {
    const url = new URL(config.url);
    if (url.protocol !== "https:") throw new Error("Supabase URL must use HTTPS.");
    this.baseUrl = url.toString().replace(/\/+$/, "");
    if (!config.serviceKey.trim()) throw new Error("Supabase service key is not configured.");
    this.key = config.serviceKey;
    this.fetcher = config.fetcher ?? fetch;
    this.pageSize = config.pageSize ?? 1000;
  }

  /** Fetch one page of rows ordered by id. Returns [] when exhausted. */
  async fetchPage(table: string, offset: number, limit?: number): Promise<Row[]> {
    assertSafeIdentifier(table);
    const size = limit ?? this.pageSize;
    const url =
      `${this.baseUrl}/rest/v1/${table}` + `?select=*&order=id.asc&limit=${size}&offset=${offset}`;
    const response = await this.fetcher(url, {
      headers: {
        apikey: this.key,
        Authorization: `Bearer ${this.key}`,
        Accept: "application/json",
      },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Supabase read failed for ${table}: HTTP ${response.status} ${detail.slice(0, 200)}`,
      );
    }
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error(`Supabase returned a non-array for ${table}.`);
    return payload as Row[];
  }

  /** RowSource adapter: offset pagination exposed as an opaque cursor. */
  async fetchBatch(table: string, cursor: string | null, limit: number): Promise<SyncBatch> {
    const offset = cursor === null ? 0 : Number(cursor);
    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error(`Invalid sync cursor for ${table}: ${cursor}`);
    }
    const rows = await this.fetchPage(table, offset, limit);
    const hasMore = rows.length === limit;
    return { rows, cursorOut: hasMore ? String(offset + rows.length) : null, hasMore };
  }
}

export interface SupabaseSyncState {
  tableName: string;
  rowsSynced: number;
  lastRunAt: string | null;
  lastError: string | null;
  status: "idle" | "syncing" | "failed" | "complete";
}

export class SupabaseSyncStateStore {
  constructor(private readonly db: Queryable) {}

  async ensureSchema(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS supabase_sync_state (
      table_name VARCHAR(64) NOT NULL PRIMARY KEY,
      rows_synced BIGINT NOT NULL DEFAULT 0,
      last_run_at DATETIME(6) NULL,
      last_error TEXT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'idle'
    )`);
  }

  async get(tableName: string): Promise<SupabaseSyncState | null> {
    const [rows] = await this.db.query("SELECT * FROM supabase_sync_state WHERE table_name = ?", [
      tableName,
    ]);
    const row = (rows as Record<string, unknown>[])[0];
    if (!row) return null;
    return {
      tableName: String(row.table_name),
      rowsSynced: Number(row.rows_synced),
      lastRunAt: row.last_run_at ? new Date(row.last_run_at as string).toISOString() : null,
      lastError: (row.last_error as string | null) ?? null,
      status: row.status as SupabaseSyncState["status"],
    };
  }

  async save(state: SupabaseSyncState): Promise<void> {
    await this.db.query(
      `INSERT INTO supabase_sync_state (table_name, rows_synced, last_run_at, last_error, status)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         rows_synced = VALUES(rows_synced),
         last_run_at = VALUES(last_run_at),
         last_error = VALUES(last_error),
         status = VALUES(status)`,
      [state.tableName, state.rowsSynced, state.lastRunAt, state.lastError, state.status],
    );
  }
}

export interface TableSyncResult {
  table: string;
  rows: number;
  error: string | null;
}

export interface SupabaseToMariaDbOptions {
  source: RowSource;
  db: Queryable;
  tables: string[];
  /** Prefix applied to destination table names (e.g. "sb_" → sb_sales). */
  tablePrefix?: string;
  pageSize?: number;
  now?: () => Date;
}

function toSqlValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString().slice(0, 23).replace("T", " ");
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return value;
}

function unionKeys(rows: Row[]): string[] {
  const keys = new Set<string>();
  for (const row of rows) for (const key of Object.keys(row)) keys.add(key);
  return [...keys];
}

async function upsertChunk(
  db: Queryable,
  table: string,
  columns: string[],
  rows: Row[],
): Promise<void> {
  if (rows.length === 0) return;
  const colList = columns.map(quoteIdent).join(", ");
  const updateList = columns
    .filter((c) => c !== "id")
    .map((c) => `${quoteIdent(c)} = VALUES(${quoteIdent(c)})`)
    .join(", ");
  const suffix = updateList ? ` ON DUPLICATE KEY UPDATE ${updateList}` : "";
  for (let offset = 0; offset < rows.length; offset += UPSERT_CHUNK_SIZE) {
    const chunk = rows.slice(offset, offset + UPSERT_CHUNK_SIZE);
    const values = chunk.map((row) => columns.map((c) => toSqlValue(row[c])));
    await db.query(`INSERT INTO ${quoteIdent(table)} (${colList}) VALUES ?${suffix}`, [values]);
  }
}

/**
 * Full-scan sync of Supabase public tables into MariaDB. Idempotent: rows are
 * upserted by id, so re-runs are safe. Destination columns are LONGTEXT except
 * id CHAR(36) PRIMARY KEY; new columns discovered mid-sync are added via ALTER.
 */
export async function syncSupabaseToMariaDb(
  options: SupabaseToMariaDbOptions,
): Promise<TableSyncResult[]> {
  const { source, db, tables } = options;
  const tablePrefix = options.tablePrefix ?? "";
  if (tablePrefix && !/^[a-z][a-z0-9_]{0,20}$/.test(tablePrefix)) {
    throw new Error("tablePrefix must be a lowercase SQL identifier fragment.");
  }
  const pageSize = options.pageSize ?? 1000;
  const now = options.now ?? (() => new Date());
  const stateStore = new SupabaseSyncStateStore(db);
  await stateStore.ensureSchema();

  const results: TableSyncResult[] = [];

  for (const table of tables) {
    assertSafeIdentifier(table);
    const destTable = assertSafeIdentifier(`${tablePrefix}${table}`);
    const state: SupabaseSyncState = (await stateStore.get(table)) ?? {
      tableName: table,
      rowsSynced: 0,
      lastRunAt: null,
      lastError: null,
      status: "idle",
    };
    state.status = "syncing";
    state.lastError = null;
    await stateStore.save(state);

    let total = 0;
    try {
      // Ensure the destination table exists once we know the column set.
      let columns: string[] | null = null;
      let cursor: string | null = null;
      for (;;) {
        const batch = await source.fetchBatch(table, cursor, pageSize);
        const rows = batch.rows;
        if (rows.length === 0) break;

        const keys = unionKeys(rows);
        if (columns === null) {
          columns = keys.includes("id") ? keys : ["id", ...keys];
          const defs = columns.map((c) =>
            c === "id"
              ? `${quoteIdent(c)} CHAR(36) NOT NULL PRIMARY KEY`
              : `${quoteIdent(c)} LONGTEXT NULL`,
          );
          await db.query(
            `CREATE TABLE IF NOT EXISTS ${quoteIdent(destTable)} (${defs.join(", ")})`,
          );
        } else {
          for (const key of keys) {
            if (!columns.includes(key)) {
              await db.query(
                `ALTER TABLE ${quoteIdent(destTable)} ADD COLUMN ${quoteIdent(key)} LONGTEXT NULL`,
              );
              columns.push(key);
            }
          }
        }

        await upsertChunk(db, destTable, columns, rows);
        total += rows.length;
        cursor = batch.cursorOut;
        if (batch.hasMore && cursor === null) {
          throw new Error(`Row source for ${table} reported has_more without a cursor.`);
        }
        if (!batch.hasMore) break;
      }

      state.status = "complete";
      state.rowsSynced = total;
      state.lastRunAt = now().toISOString();
      await stateStore.save(state);
      results.push({ table, rows: total, error: null });
    } catch (error) {
      state.status = "failed";
      state.lastError = (error instanceof Error ? error.message : String(error)).slice(0, 500);
      state.lastRunAt = now().toISOString();
      await stateStore.save(state);
      results.push({ table, rows: total, error: state.lastError });
    }
  }

  return results;
}
