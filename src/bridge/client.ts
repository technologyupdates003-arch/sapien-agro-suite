import { parseManifest } from "./manifest";
import { BridgeImportError } from "./types";
import type { AckStatus, BatchStatus, BridgeApi, BridgeBatch, BridgeManifest } from "./types";

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type WaitLike = (milliseconds: number) => Promise<void>;

export interface BridgeClientOptions {
  baseUrl: string;
  token: string;
  fetcher?: FetchLike;
  wait?: WaitLike;
  maxRetries?: number;
  maxRetryDelayMs?: number;
}

function safeBaseUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BridgeImportError("Bridge base URL is invalid.");
  }
  const isLoopback = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback)) {
    throw new BridgeImportError("Bridge URL must use HTTPS except for local loopback development.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new BridgeImportError("Bridge URL must not include credentials, query parameters, or a fragment.");
  }
  return url.toString().replace(/\/+$/, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseAckStatus(value: unknown, expectedBatchId: string): BatchStatus {
  if (!isRecord(value) || typeof value.batch_id !== "string" || value.batch_id !== expectedBatchId) {
    throw new BridgeImportError("Bridge returned an invalid batch status response.");
  }
  // Un-acknowledged batches report ack_status: null — treat as "received".
  const ack = value.ack_status === null ? "received" : value.ack_status;
  if (ack !== "received" && ack !== "applied" && ack !== "failed") {
    throw new BridgeImportError("Bridge returned an unsupported batch acknowledgement status.");
  }
  const status: BatchStatus = { batch_id: value.batch_id, ack_status: ack };
  if (typeof value.detail === "string") status.detail = value.detail.slice(0, 1000);
  return status;
}

function parseBatch(value: unknown): BridgeBatch {
  if (!isRecord(value)) throw new BridgeImportError("Bridge returned an invalid export batch.");
  if (typeof value.batch_id !== "string" || value.batch_id.trim().length === 0 || value.batch_id.length > 255) {
    throw new BridgeImportError("Bridge export batch has an invalid batch ID.");
  }
  if (value.cursor_out !== null && typeof value.cursor_out !== "string") {
    throw new BridgeImportError("Bridge export batch has an invalid output cursor.");
  }
  if (typeof value.has_more !== "boolean" || !Array.isArray(value.rows)) {
    throw new BridgeImportError("Bridge export batch has invalid pagination data.");
  }
  if (!value.rows.every(isRecord)) throw new BridgeImportError("Bridge export batch contains an invalid row.");
  return {
    batch_id: value.batch_id,
    cursor_out: value.cursor_out,
    has_more: value.has_more,
    rows: value.rows,
  };
}

function retryAfterMs(response: Response, maxDelayMs: number): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, maxDelayMs);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, Math.min(date - Date.now(), maxDelayMs));
  return null;
}

export class HttpBridgeClient implements BridgeApi {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetcher: FetchLike;
  private readonly wait: WaitLike;
  private readonly maxRetries: number;
  private readonly maxRetryDelayMs: number;

  constructor(options: BridgeClientOptions) {
    if (!options.token.trim()) throw new BridgeImportError("Bridge bearer token is not configured.");
    this.baseUrl = safeBaseUrl(options.baseUrl);
    this.token = options.token;
    this.fetcher = options.fetcher ?? fetch;
    this.wait = options.wait ?? ((milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)));
    this.maxRetries = options.maxRetries ?? 4;
    this.maxRetryDelayMs = options.maxRetryDelayMs ?? 30000;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0 || this.maxRetries > 10) {
      throw new BridgeImportError("Bridge retry count is invalid.");
    }
  }

  async getManifest(): Promise<BridgeManifest> {
    const payload = await this.requestJson("/manifest");
    return parseManifest(payload);
  }

  async getExport(tableName: string, cursor: string | null, limit: number, requestId: string): Promise<BridgeBatch> {
    const query = new URLSearchParams({ limit: String(limit), request_id: requestId });
    if (cursor !== null) query.set("cursor", cursor);
    return parseBatch(await this.requestJson(`/exports/${encodeURIComponent(tableName)}?${query.toString()}`));
  }

  async getBatchStatus(batchId: string): Promise<BatchStatus> {
    const response = await this.requestJson(`/batches/${encodeURIComponent(batchId)}`);
    return parseAckStatus(response, batchId);
  }

  async acknowledge(batchId: string, ackStatus: AckStatus, detail?: string): Promise<BatchStatus> {
    const body: Record<string, string> = { ack_status: ackStatus };
    if (detail !== undefined) body.detail = detail.slice(0, 1000);
    const response = await this.requestJson(`/batches/${encodeURIComponent(batchId)}/ack`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return parseAckStatus(response, batchId);
  }

  private async requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
    const url = new URL(path.replace(/^\//, ""), `${this.baseUrl}/`);
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    headers.set("Authorization", `Bearer ${this.token}`);

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      let response: Response;
      try {
        response = await this.fetcher(url, { ...init, headers });
      } catch {
        if (attempt < this.maxRetries) {
          await this.wait(Math.min(500 * 2 ** attempt, this.maxRetryDelayMs));
          continue;
        }
        throw new BridgeImportError("Bridge request failed because the service could not be reached.");
      }

      const retryable = response.status === 429 || response.status >= 500;
      if (retryable && attempt < this.maxRetries) {
        const delay = retryAfterMs(response, this.maxRetryDelayMs) ?? Math.min(500 * 2 ** attempt, this.maxRetryDelayMs);
        await this.wait(delay);
        continue;
      }
      if (!response.ok) {
        throw new BridgeImportError(`Bridge endpoint returned HTTP ${response.status}.`);
      }
      try {
        const payload: unknown = await response.json();
        // Bridge v1 wraps successful payloads in a { data: ... } envelope.
        if (isRecord(payload) && "data" in payload) return payload.data;
        return payload;
      } catch {
        throw new BridgeImportError("Bridge endpoint returned invalid JSON.");
      }
    }
    throw new BridgeImportError("Bridge request stopped after retry attempts were exhausted.");
  }
}