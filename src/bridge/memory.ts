import type { BridgeSyncState, BridgeStateStore, BridgeTable, DestinationStore } from "./types";

export class InMemoryStateStore implements BridgeStateStore {
  private readonly states = new Map<string, BridgeSyncState>();

  async get(tableName: string): Promise<BridgeSyncState | null> {
    const state = this.states.get(tableName);
    return state ? { ...state } : null;
  }

  async save(state: BridgeSyncState): Promise<void> {
    this.states.set(state.tableName, { ...state });
  }

  all(): BridgeSyncState[] {
    return [...this.states.values()].map((state) => ({ ...state }));
  }
}

export class InMemoryDestinationStore implements DestinationStore {
  readonly tables = new Map<string, Record<string, unknown>[]>();
  readonly ensured: string[] = [];

  async ensureTable(table: BridgeTable): Promise<void> {
    this.ensured.push(table.name);
    if (!this.tables.has(table.name)) this.tables.set(table.name, []);
  }

  async upsertRows(table: BridgeTable, rows: Record<string, unknown>[]): Promise<void> {
    const existing = this.tables.get(table.name) ?? [];
    const byId = new Map(existing.map((row) => [String(row.id), row]));
    for (const row of rows) byId.set(String(row.id), { ...row });
    this.tables.set(table.name, [...byId.values()]);
  }

  rows(tableName: string): Record<string, unknown>[] {
    return this.tables.get(tableName) ?? [];
  }
}
