import { describe, expect, it } from "vitest";
import { BridgeImporter } from "./importer";
import { InMemoryDestinationStore, InMemoryStateStore } from "./memory";
import { BridgeImportError } from "./types";
import type {
  AckStatus,
  BatchStatus,
  BridgeApi,
  BridgeBatch,
  BridgeManifest,
  BridgeSyncState,
} from "./types";

function manifest(tables: BridgeManifest["tables"]): BridgeManifest {
  return { contract_version: "1.0.0", tables, limits: { max_batch_size: 100 } };
}

function table(
  name: string,
  dependsOn: string[] = [],
  fields: string[] = ["id", "name"],
): BridgeManifest["tables"][number] {
  return {
    name,
    depends_on: dependsOn,
    mutation_tracking: "updated_at",
    fields,
  };
}

interface ExportCall {
  table: string;
  cursor: string | null;
  requestId: string;
}

class MockBridge implements BridgeApi {
  readonly exportCalls: ExportCall[] = [];
  readonly acks: { batchId: string; status: AckStatus }[] = [];
  readonly batchStatuses = new Map<string, AckStatus>();
  exportError: Error | null = null;
  ackError: Error | null = null;
  private requestIds = new Map<string, number>();
  private tableProgress = new Map<string, number>();

  constructor(
    private readonly m: BridgeManifest,
    private readonly batches: Record<string, BridgeBatch[]>,
  ) {}

  async getManifest(): Promise<BridgeManifest> {
    return this.m;
  }

  async getExport(
    tableName: string,
    cursor: string | null,
    _limit: number,
    requestId: string,
  ): Promise<BridgeBatch> {
    this.exportCalls.push({ table: tableName, cursor, requestId });
    if (this.exportError) throw this.exportError;
    const queue = this.batches[tableName] ?? [];
    const key = `${tableName}:${requestId}`;
    let index = this.requestIds.get(key);
    if (index === undefined) {
      // New request_id advances to the next batch; a replayed request_id
      // returns the same batch (idempotent replay).
      index = this.tableProgress.get(tableName) ?? 0;
      this.tableProgress.set(tableName, index + 1);
      this.requestIds.set(key, index);
    }
    const batch = queue[index];
    if (!batch) throw new BridgeImportError(`No mock batch for ${tableName}`);
    return { ...batch, rows: batch.rows.map((row) => ({ ...row })) };
  }

  async getBatchStatus(batchId: string): Promise<BatchStatus> {
    return { batch_id: batchId, ack_status: this.batchStatuses.get(batchId) ?? "received" };
  }

  async acknowledge(batchId: string, ackStatus: AckStatus): Promise<BatchStatus> {
    this.acks.push({ batchId, status: ackStatus });
    if (this.ackError) {
      const error = this.ackError;
      this.ackError = null;
      throw error;
    }
    this.batchStatuses.set(batchId, ackStatus);
    return { batch_id: batchId, ack_status: ackStatus };
  }
}

function setup(m: BridgeManifest, batches: Record<string, BridgeBatch[]>) {
  const api = new MockBridge(m, batches);
  const stateStore = new InMemoryStateStore();
  const destination = new InMemoryDestinationStore();
  let counter = 0;
  const importer = new BridgeImporter({
    api,
    stateStore,
    destination,
    generateRequestId: () => `req-${++counter}`,
    now: () => new Date("2026-12-06T00:00:00Z"),
  });
  return { api, stateStore, destination, importer };
}

const singleBatch = (
  rows: Record<string, unknown>[],
  hasMore = false,
  cursorOut: string | null = null,
) => [{ batch_id: "b1", cursor_out: cursorOut, has_more: hasMore, rows }];

describe("BridgeImporter", () => {
  it("imports tables in dependency order and marks them complete", async () => {
    const m = manifest([table("products", ["categories"]), table("categories")]);
    const { importer, destination, stateStore } = setup(m, {
      categories: singleBatch([{ id: "c1", name: "Feed" }]),
      products: singleBatch([{ id: "p1", name: "Dairy Meal", category_id: "c1" }]),
    });

    const summary = await importer.run();

    expect(destination.ensured).toEqual(["categories", "products"]);
    expect(summary.failedTables).toEqual([]);
    expect(summary.importedRows).toBe(2);
    const states = await Promise.all(
      ["categories", "products"].map((name) => stateStore.get(name)),
    );
    expect(states.every((s) => s?.status === "complete")).toBe(true);
    expect(states[0]?.rowsImported).toBe(1);
  });

  it("follows pagination cursors until has_more is false", async () => {
    const m = manifest([table("items")]);
    const api = new MockBridge(m, {
      items: [
        { batch_id: "b1", cursor_out: "c1", has_more: true, rows: [{ id: "1" }] },
        { batch_id: "b2", cursor_out: null, has_more: false, rows: [{ id: "2" }] },
      ],
    });
    const importer = new BridgeImporter({
      api,
      stateStore: new InMemoryStateStore(),
      destination: new InMemoryDestinationStore(),
      generateRequestId: (() => {
        let i = 0;
        return () => `req-${++i}`;
      })(),
    });

    const summary = await importer.run();

    expect(summary.importedRows).toBe(2);
    expect(api.exportCalls.map((c) => c.cursor)).toEqual([null, "c1"]);
    expect(api.acks.map((a) => a.batchId)).toEqual(["b1", "b2"]);
  });

  it("replays the same request_id and upserts idempotently after an ack failure", async () => {
    const m = manifest([table("items")]);
    const { api, stateStore, destination, importer } = setup(m, {
      items: singleBatch([{ id: "1", name: "Alpha" }]),
    });
    api.ackError = new BridgeImportError("temporary ack failure");

    const first = await importer.run();
    expect(first.failedTables).toEqual(["items"]);
    const midState = await stateStore.get("items");
    expect(midState?.status).toBe("failed");
    expect(midState?.batchId).toBe("b1");
    expect(midState?.pendingRequestId).toBe("req-1");

    const second = await importer.run();
    expect(second.failedTables).toEqual([]);
    // Re-export reused the in-flight request id and cursor.
    expect(api.exportCalls[1]).toMatchObject({ cursor: null, requestId: "req-1" });
    // Upsert is idempotent: still exactly one row, one batch counted.
    expect(destination.rows("items")).toHaveLength(1);
    const finalState = await stateStore.get("items");
    expect(finalState?.status).toBe("complete");
    expect(finalState?.batchesImported).toBe(1);
    expect(finalState?.rowsImported).toBe(1);
  });

  it("finalizes locally when the bridge already recorded the batch as applied", async () => {
    const m = manifest([table("items")]);
    const { api, stateStore, destination, importer } = setup(m, { items: [] });
    await stateStore.save({
      tableName: "items",
      cursor: "c0",
      pendingRequestId: "req-9",
      batchId: "b9",
      pendingCursorOut: null,
      pendingHasMore: false,
      pendingRowsCount: 3,
      rowsImported: 10,
      batchesImported: 4,
      failedCount: 1,
      lastError: "old",
      lastSuccessAt: null,
      status: "awaiting_ack",
    });
    api.batchStatuses.set("b9", "applied");

    const summary = await importer.run();

    expect(summary.failedTables).toEqual([]);
    expect(api.exportCalls).toHaveLength(0);
    const state = await stateStore.get("items");
    expect(state?.status).toBe("complete");
    expect(state?.cursor).toBeNull();
    expect(state?.rowsImported).toBe(13);
    expect(state?.batchesImported).toBe(5);
    expect(destination.ensured).toContain("items");
  });

  it("drops unapproved fields and fails rows without a valid id", async () => {
    const m = manifest([table("items", [], ["id", "name"])]);
    const { importer, destination, stateStore } = setup(m, {
      items: singleBatch([
        { id: "1", name: "ok", secret_field: "drop-me", internal: 42 },
        { name: "no id here" },
      ]),
    });

    const summary = await importer.run();

    expect(summary.failedTables).toEqual(["items"]);
    expect(destination.rows("items")).toHaveLength(0);
    expect((await stateStore.get("items"))?.lastError).toContain("valid id");
  });

  it("keeps allow-listed fields only", async () => {
    const m = manifest([table("items")]);
    const { importer, destination } = setup(m, {
      items: singleBatch([{ id: "1", name: "ok", extra: "x" }]),
    });

    await importer.run();

    expect(destination.rows("items")[0]).toEqual({ id: "1", name: "ok" });
  });

  it("blocks dependents when a dependency fails", async () => {
    const m = manifest([table("child", ["parent"]), table("parent")]);
    const { api, stateStore, importer } = setup(m, {
      parent: [],
      child: singleBatch([{ id: "1" }]),
    });
    api.exportError = new BridgeImportError("bridge unreachable");

    const summary = await importer.run();

    expect(summary.failedTables).toEqual(["parent"]);
    expect(summary.blockedTables).toEqual(["child"]);
    expect((await stateStore.get("parent"))?.status).toBe("failed");
    expect((await stateStore.get("child"))?.status).toBe("blocked");
  });

  it("does not refetch tables already complete", async () => {
    const m = manifest([table("items")]);
    const { api, stateStore, importer } = setup(m, { items: singleBatch([{ id: "1" }]) });
    await stateStore.save({
      tableName: "items",
      cursor: null,
      pendingRequestId: null,
      batchId: null,
      pendingCursorOut: null,
      pendingHasMore: null,
      pendingRowsCount: null,
      rowsImported: 5,
      batchesImported: 2,
      failedCount: 0,
      lastError: null,
      lastSuccessAt: "2026-12-01T00:00:00.000Z",
      status: "complete",
    } satisfies BridgeSyncState);

    const summary = await importer.run();

    expect(summary.importedRows).toBe(0);
    expect(api.exportCalls).toHaveLength(0);
  });
});
