import { describe, expect, it } from "vitest";
import { SupabaseRestClient, syncSupabaseToMariaDb } from "./supabase-sync";

function fakeDb() {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      return [[]];
    },
  };
  return { db, calls };
}

function fakeFetch(pages: Record<string, unknown[][]>) {
  const requested: string[] = [];
  const fetcher = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    const table = url.match(/rest\/v1\/([a-z_]+)/)?.[1] ?? "";
    const offset = Number(new URL(url).searchParams.get("offset") ?? "0");
    const page = pages[table]?.[Math.floor(offset / 1000)] ?? [];
    return new Response(JSON.stringify(page), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { fetcher, requested };
}

function client(fetcher: typeof fetch) {
  return new SupabaseRestClient({
    url: "https://example.supabase.co",
    serviceKey: "test-key",
    fetcher,
    pageSize: 1000,
  });
}

describe("syncSupabaseToMariaDb", () => {
  it("creates destination tables and upserts all pages", async () => {
    const rows1 = Array.from({ length: 1000 }, (_, i) => ({ id: `a${i}`, name: `n${i}` }));
    const rows2 = [{ id: "b1", name: "last" }];
    const { fetcher } = fakeFetch({ items: [rows1, rows2] });
    const { db, calls } = fakeDb();

    const results = await syncSupabaseToMariaDb({
      supabase: client(fetcher),
      db,
      tables: ["items"],
      now: () => new Date("2026-12-07T00:00:00Z"),
    });

    expect(results).toEqual([{ table: "items", rows: 1001, error: null }]);
    const create = calls.find((c) => c.sql.includes("CREATE TABLE IF NOT EXISTS `items`"));
    expect(create?.sql).toContain("CHAR(36) NOT NULL PRIMARY KEY");
    const inserts = calls.filter((c) => c.sql.includes("INSERT INTO `items`"));
    expect(inserts.length).toBe(3); // 1001 rows chunked at 500
    const stateInsert = calls.find((c) => c.sql.includes("supabase_sync_state"));
    expect(stateInsert).toBeDefined();
  });

  it("includes every discovered column in the destination table", async () => {
    const fetcher = (async () =>
      new Response(
        JSON.stringify([
          { id: "1", a: 1 },
          { id: "2", a: 2, extra: "new-col" },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;
    const { db, calls } = fakeDb();

    await syncSupabaseToMariaDb({ supabase: client(fetcher), db, tables: ["items"] });

    const create = calls.find((c) => c.sql.includes("CREATE TABLE IF NOT EXISTS `items`"));
    expect(create?.sql).toContain("`extra`");
  });

  it("marks the table failed when Supabase returns an error", async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ message: "permission denied" }), {
        status: 403,
      })) as typeof fetch;
    const { db, calls } = fakeDb();

    const results = await syncSupabaseToMariaDb({
      supabase: client(fetcher),
      db,
      tables: ["items"],
    });

    expect(results[0].error).toContain("HTTP 403");
    const stateSave = calls.filter((c) => c.sql.includes("supabase_sync_state")).pop();
    expect(stateSave?.params?.[4]).toBe("failed");
  });
});
