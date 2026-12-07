import { approvedRow, orderTablesByDependencies } from "./manifest";
import { BridgeImportError } from "./types";
import type {
  AckStatus,
  BridgeApi,
  BridgeManifest,
  BridgeStateStore,
  BridgeSyncState,
  BridgeTable,
  DestinationStore,
  RunSummary,
} from "./types";

export interface BridgeImporterOptions {
  api: BridgeApi;
  stateStore: BridgeStateStore;
  destination: DestinationStore;
  generateRequestId?: () => string;
  now?: () => Date;
  maxBatchesPerTable?: number;
}

const DEFAULT_MAX_BATCHES_PER_TABLE = 10000;

function freshState(tableName: string): BridgeSyncState {
  return {
    tableName,
    cursor: null,
    pendingRequestId: null,
    batchId: null,
    pendingCursorOut: null,
    pendingHasMore: null,
    pendingRowsCount: null,
    rowsImported: 0,
    batchesImported: 0,
    failedCount: 0,
    lastError: null,
    lastSuccessAt: null,
    status: "pending",
  };
}

function safeMessage(error: unknown): string {
  if (error instanceof BridgeImportError) return error.safeMessage;
  if (error instanceof Error && error.message) return error.message.slice(0, 500);
  return "Unknown bridge import error.";
}

export class BridgeImporter {
  private readonly api: BridgeApi;
  private readonly stateStore: BridgeStateStore;
  private readonly destination: DestinationStore;
  private readonly generateRequestId: () => string;
  private readonly now: () => Date;
  private readonly maxBatchesPerTable: number;

  constructor(options: BridgeImporterOptions) {
    this.api = options.api;
    this.stateStore = options.stateStore;
    this.destination = options.destination;
    this.generateRequestId = options.generateRequestId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date());
    this.maxBatchesPerTable = options.maxBatchesPerTable ?? DEFAULT_MAX_BATCHES_PER_TABLE;
  }

  async run(): Promise<RunSummary> {
    const manifest = await this.api.getManifest();
    const ordered = orderTablesByDependencies(manifest.tables);
    const limit = manifest.limits.max_batch_size;

    const states = new Map<string, BridgeSyncState>();
    for (const table of ordered) {
      states.set(table.name, (await this.stateStore.get(table.name)) ?? freshState(table.name));
    }

    const summary: RunSummary = {
      tableCount: ordered.length,
      importedRows: 0,
      importedBatches: 0,
      failedTables: [],
      blockedTables: [],
    };

    for (const table of ordered) {
      const state = states.get(table.name)!;
      if (state.status === "complete") continue;

      const blockedBy = table.depends_on.filter((dep) => {
        const depState = states.get(dep);
        return (
          depState !== undefined && (depState.status === "failed" || depState.status === "blocked")
        );
      });
      if (blockedBy.length > 0) {
        state.status = "blocked";
        state.lastError = `Blocked by failed dependency: ${blockedBy.join(", ")}`;
        await this.stateStore.save(state);
        summary.blockedTables.push(table.name);
        continue;
      }

      try {
        const result = await this.importTable(table, state, limit);
        summary.importedRows += result.rows;
        summary.importedBatches += result.batches;
      } catch (error) {
        state.status = "failed";
        state.failedCount += 1;
        state.lastError = safeMessage(error);
        await this.stateStore.save(state);
        summary.failedTables.push(table.name);
      }
    }

    return summary;
  }

  private async importTable(
    table: BridgeTable,
    state: BridgeSyncState,
    limit: number,
  ): Promise<{ rows: number; batches: number }> {
    await this.destination.ensureTable(table);

    let rows = 0;
    let batches = 0;
    let guard = 0;

    for (;;) {
      if (guard >= this.maxBatchesPerTable) {
        throw new BridgeImportError(`Table ${table.name} exceeded the per-run batch limit.`);
      }
      guard += 1;

      // Recover an in-flight batch: if the bridge already recorded our ack as
      // applied, finalize locally without re-fetching or re-writing rows.
      if (state.batchId !== null) {
        const status = await this.api.getBatchStatus(state.batchId);
        if (status.ack_status === "applied") {
          const done = this.finalizeBatch(state);
          await this.stateStore.save(state);
          if (done) break;
          continue;
        }
        // Otherwise replay the same request_id so the bridge returns the same batch.
      }

      const requestId = state.pendingRequestId ?? this.generateRequestId();
      state.pendingRequestId = requestId;
      state.status = "fetching";
      state.lastError = null;
      await this.stateStore.save(state);

      const batch = await this.api.getExport(table.name, state.cursor, limit, requestId);
      if (batch.has_more && batch.cursor_out === null) {
        throw new BridgeImportError(
          `Bridge export for ${table.name} has more pages but no cursor.`,
        );
      }

      const approvedRows = batch.rows.map((row) => approvedRow(table, row));

      state.batchId = batch.batch_id;
      state.pendingCursorOut = batch.cursor_out;
      state.pendingHasMore = batch.has_more;
      state.pendingRowsCount = approvedRows.length;
      state.status = "applying";
      await this.stateStore.save(state);

      await this.destination.upsertRows(table, approvedRows);

      state.status = "awaiting_ack";
      await this.stateStore.save(state);

      const ack = await this.api.acknowledge(batch.batch_id, "applied" satisfies AckStatus);
      if (ack.ack_status !== "applied") {
        throw new BridgeImportError(
          `Bridge did not confirm batch ${batch.batch_id} as applied (${ack.ack_status}).`,
        );
      }

      const done = this.finalizeBatch(state);
      await this.stateStore.save(state);
      rows += approvedRows.length;
      batches += 1;
      if (done) break;
    }

    return { rows, batches };
  }

  private finalizeBatch(state: BridgeSyncState): boolean {
    const hasMore = state.pendingHasMore === true;
    state.cursor = state.pendingCursorOut;
    state.rowsImported += state.pendingRowsCount ?? 0;
    state.batchesImported += 1;
    state.pendingRequestId = null;
    state.batchId = null;
    state.pendingCursorOut = null;
    state.pendingHasMore = null;
    state.pendingRowsCount = null;
    state.lastSuccessAt = this.now().toISOString();
    state.status = hasMore ? "pending" : "complete";
    return !hasMore;
  }
}
