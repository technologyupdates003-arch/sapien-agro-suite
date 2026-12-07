import { describe, expect, it } from "vitest";
import { LovableExportClient } from "./lovable-export";

function client(handler: (url: string) => { status?: number; body: unknown }) {
  const requested: { url: string; token: string | null }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requested.push({
      url,
      token: new Headers(init?.headers).get("X-Sync-Token"),
    });
    const res = handler(url);
    return new Response(JSON.stringify(res.body), {
      status: res.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return {
    client: new LovableExportClient({
      baseUrl: "https://app.example.com",
      token: "s3cret",
      fetcher,
    }),
    requested,
  };
}

describe("LovableExportClient", () => {
  it("sends the sync token and unwraps the data envelope", async () => {
    const { client: c, requested } = client(() => ({
      body: { data: { table: "sales", cursor_out: "cur-2", has_more: true, rows: [{ id: "1" }] } },
    }));

    const batch = await c.fetchBatch("sales", null, 100);

    expect(batch).toEqual({ rows: [{ id: "1" }], cursorOut: "cur-2", hasMore: true });
    expect(requested[0].url).toContain("/api/sync-export/sales?limit=100");
    expect(requested[0].token).toBe("s3cret");
  });

  it("passes the cursor through as a query param", async () => {
    const { client: c, requested } = client(() => ({
      body: { data: { cursor_out: null, has_more: false, rows: [] } },
    }));

    await c.fetchBatch("sales", "cur-9", 50);

    expect(requested[0].url).toContain("cursor=cur-9");
    expect(requested[0].url).toContain("limit=50");
  });

  it("rejects non-HTTPS base URLs", () => {
    expect(
      () =>
        new LovableExportClient({ baseUrl: "http://app.example.com", token: "x", fetcher: fetch }),
    ).toThrow(/HTTPS/);
  });

  it("throws on HTTP errors and invalid payloads", async () => {
    const { client: c } = client(() => ({ status: 401, body: { message: "nope" } }));
    await expect(c.fetchBatch("sales", null, 10)).rejects.toThrow(/HTTP 401/);

    const { client: bad } = client(() => ({ body: { data: { rows: "nope" } } }));
    await expect(bad.fetchBatch("sales", null, 10)).rejects.toThrow(/invalid batch/);
  });
});
