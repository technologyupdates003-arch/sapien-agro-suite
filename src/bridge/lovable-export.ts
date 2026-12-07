import { assertSafeIdentifier } from "./supabase-sync";
import type { RowSource, SyncBatch } from "./supabase-sync";

type Row = Record<string, unknown>;
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LovableExportConfig {
  /** Base URL of the app, e.g. https://pos.pandatechs.co.ke — no trailing path. */
  baseUrl: string;
  /** Shared secret sent as X-Sync-Token. Must match SYNC_EXPORT_TOKEN server-side. */
  token: string;
  fetcher?: FetchLike;
  pageSize?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * RowSource backed by the app's GET /api/sync-export/{table} endpoint.
 * The endpoint keeps the Supabase service key inside the app runtime; this
 * client only needs the shared sync token.
 */
export class LovableExportClient implements RowSource {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetcher: FetchLike;
  readonly pageSize: number;

  constructor(config: LovableExportConfig) {
    const url = new URL(config.baseUrl);
    if (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      throw new Error("Export base URL must use HTTPS except for local loopback.");
    }
    this.baseUrl = url.toString().replace(/\/+$/, "");
    if (!config.token.trim()) throw new Error("Sync export token is not configured.");
    this.token = config.token;
    this.fetcher = config.fetcher ?? fetch;
    this.pageSize = config.pageSize ?? 500;
  }

  async fetchBatch(table: string, cursor: string | null, limit: number): Promise<SyncBatch> {
    assertSafeIdentifier(table);
    const query = new URLSearchParams({ limit: String(limit) });
    if (cursor !== null) query.set("cursor", cursor);
    const url = `${this.baseUrl}/api/sync-export/${table}?${query.toString()}`;
    const response = await this.fetcher(url, {
      headers: { "X-Sync-Token": this.token, Accept: "application/json" },
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Sync export failed for ${table}: HTTP ${response.status} ${detail.slice(0, 200)}`,
      );
    }
    const payload: unknown = await response.json();
    const data = isRecord(payload) && "data" in payload ? payload.data : payload;
    if (
      !isRecord(data) ||
      !Array.isArray(data.rows) ||
      typeof data.has_more !== "boolean" ||
      (data.cursor_out !== null && typeof data.cursor_out !== "string")
    ) {
      throw new Error(`Sync export returned an invalid batch for ${table}.`);
    }
    return {
      rows: data.rows as Row[],
      cursorOut: data.cursor_out as string | null,
      hasMore: data.has_more,
    };
  }
}
