export type MutationTracking =
  | "append_only"
  | "updated_at"
  | "created_at"
  | "created_at_only"
  | "snapshot"
  | "none";

export interface BridgeTable {
  name: string;
  /** Approved column names exactly as exported by the bridge. */
  fields: string[];
  depends_on: string[];
  mutation_tracking: MutationTracking;
  cursor_column?: string;
}

export interface BridgeManifest {
  contract_version: "1.0.0";
  api_version?: string;
  generated_at?: string;
  tables: BridgeTable[];
  limits: {
    default_batch_size?: number;
    max_batch_size: number;
  };
}

export interface BridgeBatch {
  batch_id: string;
  cursor_out: string | null;
  has_more: boolean;
  rows: Record<string, unknown>[];
}

export type AckStatus = "received" | "applied" | "failed";

export interface BatchStatus {
  batch_id: string;
  ack_status: AckStatus;
  detail?: string;
}

export interface BridgeApi {
  getManifest(): Promise<BridgeManifest>;
  getExport(
    tableName: string,
    cursor: string | null,
    limit: number,
    requestId: string,
  ): Promise<BridgeBatch>;
  getBatchStatus(batchId: string): Promise<BatchStatus>;
  acknowledge(batchId: string, ackStatus: AckStatus, detail?: string): Promise<BatchStatus>;
}

export type SyncStatus =
  | "pending"
  | "fetching"
  | "applying"
  | "awaiting_ack"
  | "failed"
  | "blocked"
  | "complete";

export interface BridgeSyncState {
  tableName: string;
  cursor: string | null;
  pendingRequestId: string | null;
  batchId: string | null;
  pendingCursorOut: string | null;
  pendingHasMore: boolean | null;
  pendingRowsCount: number | null;
  rowsImported: number;
  batchesImported: number;
  failedCount: number;
  lastError: string | null;
  lastSuccessAt: string | null;
  status: SyncStatus;
}

export interface BridgeStateStore {
  get(tableName: string): Promise<BridgeSyncState | null>;
  save(state: BridgeSyncState): Promise<void>;
}

export interface DestinationStore {
  ensureTable(table: BridgeTable): Promise<void>;
  upsertRows(table: BridgeTable, rows: Record<string, unknown>[]): Promise<void>;
}

export interface RunSummary {
  tableCount: number;
  importedRows: number;
  importedBatches: number;
  failedTables: string[];
  blockedTables: string[];
}

export class BridgeImportError extends Error {
  readonly safeMessage: string;

  constructor(safeMessage: string) {
    super(safeMessage);
    this.name = "BridgeImportError";
    this.safeMessage = safeMessage;
  }
}
