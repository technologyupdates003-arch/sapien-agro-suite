import type { Connection, Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import type { BridgeStateStore, BridgeSyncState, BridgeTable, DestinationStore } from "./types";

export interface MariaDbConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  connectionLimit?: number;
}

export type Queryable = Pick<Pool | Connection | PoolConnection, "query">;

export function quoteIdent(name: string): string {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) {
    throw new Error(`Refusing to use unsafe MariaDB identifier: ${name}`);
  }
  return `\`${name}\``;
}

// The bridge manifest approves field names only (no types/nullability), so
// destination columns are LONGTEXT except the id primary key. MariaDB coerces
// the exported scalar values on write; report-friendly typing can be added
// later via an explicit mapping table if needed.
function columnDefinition(field: string): string {
  if (field === "id") return `${quoteIdent(field)} CHAR(36) NOT NULL PRIMARY KEY`;
  return `${quoteIdent(field)} LONGTEXT NULL`;
}

function toSqlValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString().slice(0, 23).replace("T", " ");
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return value;
}

const UPSERT_CHUNK_SIZE = 500;

export class MariaDbDestinationStore implements DestinationStore {
  constructor(private readonly db: Queryable) {}

  async ensureTable(table: BridgeTable): Promise<void> {
    const columns = table.fields.map(columnDefinition);
    await this.db.query(
      `CREATE TABLE IF NOT EXISTS ${quoteIdent(table.name)} (${columns.join(", ")})`,
    );
  }

  async upsertRows(table: BridgeTable, rows: Record<string, unknown>[]): Promise<void> {
    if (rows.length === 0) return;
    const names = [...table.fields];
    const columnList = names.map(quoteIdent).join(", ");
    const updateList = names
      .filter((name) => name !== "id")
      .map((name) => `${quoteIdent(name)} = VALUES(${quoteIdent(name)})`)
      .join(", ");
    const suffix = updateList ? ` ON DUPLICATE KEY UPDATE ${updateList}` : "";

    for (let offset = 0; offset < rows.length; offset += UPSERT_CHUNK_SIZE) {
      const chunk = rows.slice(offset, offset + UPSERT_CHUNK_SIZE);
      const values = chunk.map((row) => names.map((name) => toSqlValue(row[name])));
      await this.db.query(
        `INSERT INTO ${quoteIdent(table.name)} (${columnList}) VALUES ?${suffix}`,
        [values],
      );
    }
  }
}

interface SyncStateRow extends RowDataPacket {
  table_name: string;
  cursor: string | null;
  pending_request_id: string | null;
  batch_id: string | null;
  pending_cursor_out: string | null;
  pending_has_more: number | null;
  pending_rows_count: number | null;
  rows_imported: number | string;
  batches_imported: number | string;
  failed_count: number;
  last_error: string | null;
  last_success_at: Date | string | null;
  status: BridgeSyncState["status"];
}

function toIsoString(value: Date | string | null): string | null {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

export class MariaDbStateStore implements BridgeStateStore {
  constructor(private readonly db: Queryable) {}

  async ensureSchema(): Promise<void> {
    await this.db.query(`CREATE TABLE IF NOT EXISTS bridge_sync_state (
      table_name VARCHAR(64) NOT NULL PRIMARY KEY,
      cursor VARCHAR(255) NULL,
      pending_request_id VARCHAR(64) NULL,
      batch_id VARCHAR(255) NULL,
      pending_cursor_out VARCHAR(255) NULL,
      pending_has_more TINYINT(1) NULL,
      pending_rows_count INT NULL,
      rows_imported BIGINT NOT NULL DEFAULT 0,
      batches_imported BIGINT NOT NULL DEFAULT 0,
      failed_count INT NOT NULL DEFAULT 0,
      last_error TEXT NULL,
      last_success_at DATETIME(6) NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending'
    )`);
  }

  async get(tableName: string): Promise<BridgeSyncState | null> {
    const [rows] = await this.db.query<SyncStateRow[]>(
      "SELECT * FROM bridge_sync_state WHERE table_name = ?",
      [tableName],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      tableName: row.table_name,
      cursor: row.cursor,
      pendingRequestId: row.pending_request_id,
      batchId: row.batch_id,
      pendingCursorOut: row.pending_cursor_out,
      pendingHasMore: row.pending_has_more === null ? null : row.pending_has_more === 1,
      pendingRowsCount: row.pending_rows_count,
      rowsImported: Number(row.rows_imported),
      batchesImported: Number(row.batches_imported),
      failedCount: row.failed_count,
      lastError: row.last_error,
      lastSuccessAt: toIsoString(row.last_success_at),
      status: row.status,
    };
  }

  async save(state: BridgeSyncState): Promise<void> {
    await this.db.query(
      `INSERT INTO bridge_sync_state (
        table_name, cursor, pending_request_id, batch_id, pending_cursor_out,
        pending_has_more, pending_rows_count, rows_imported, batches_imported,
        failed_count, last_error, last_success_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        cursor = VALUES(cursor),
        pending_request_id = VALUES(pending_request_id),
        batch_id = VALUES(batch_id),
        pending_cursor_out = VALUES(pending_cursor_out),
        pending_has_more = VALUES(pending_has_more),
        pending_rows_count = VALUES(pending_rows_count),
        rows_imported = VALUES(rows_imported),
        batches_imported = VALUES(batches_imported),
        failed_count = VALUES(failed_count),
        last_error = VALUES(last_error),
        last_success_at = VALUES(last_success_at),
        status = VALUES(status)`,
      [
        state.tableName,
        state.cursor,
        state.pendingRequestId,
        state.batchId,
        state.pendingCursorOut,
        state.pendingHasMore === null ? null : state.pendingHasMore ? 1 : 0,
        state.pendingRowsCount,
        state.rowsImported,
        state.batchesImported,
        state.failedCount,
        state.lastError,
        state.lastSuccessAt,
        state.status,
      ],
    );
  }
}

export async function createMariaDbBridgeStores(config: MariaDbConfig): Promise<{
  stateStore: MariaDbStateStore;
  destination: MariaDbDestinationStore;
  close: () => Promise<void>;
}> {
  const { createPool } = await import("mysql2/promise");
  const pool: Pool = createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    connectionLimit: config.connectionLimit ?? 4,
    waitForConnections: true,
  });
  const stateStore = new MariaDbStateStore(pool);
  await stateStore.ensureSchema();
  const destination = new MariaDbDestinationStore(pool);
  return {
    stateStore,
    destination,
    close: () => pool.end(),
  };
}
