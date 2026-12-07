# Supabase → MariaDB sync

Pulls rows from the Lovable/Supabase project over PostgREST and upserts them
into MariaDB on the cPanel server. Idempotent: every row is upserted by `id`,
so re-running is always safe.

## Components

| Piece | Location |
| --- | --- |
| Supabase REST client + sync engine | `src/bridge/supabase-sync.ts` |
| CLI runner | `scripts/supabase-to-mariadb.ts` |
| Tests (mock fetch + mock DB) | `src/bridge/supabase-sync.test.ts` |

## How it works

1. For each configured table, pages through
   `GET /rest/v1/{table}?select=*&order=id.asc&limit=1000&offset=N` using the
   **service role key** (bypasses RLS — the anon/publishable key returns 0 rows).
2. Creates the destination table on first sight with `id CHAR(36) PRIMARY KEY`
   and every discovered column as `LONGTEXT NULL`. New columns found in later
   rows are added via `ALTER TABLE`.
3. Upserts in chunks of 500 with `INSERT … ON DUPLICATE KEY UPDATE`.
4. Records per-table progress in `supabase_sync_state`
   (`rows_synced`, `last_run_at`, `last_error`, `status`).

## Run on the server

Two source modes — the runner picks automatically:

**A. Direct Supabase REST** (needs the service role key):

```bash
cd ~/sapien-agro-suite
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH

export SUPABASE_URL="https://<project>.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="<service-role-secret>"   # NOT the anon key
export MARIADB_HOST=127.0.0.1 MARIADB_PORT=3306
export MARIADB_USER=... MARIADB_PASSWORD=... MARIADB_DATABASE=...

npx tsx scripts/supabase-to-mariadb.ts
```

**B. Through the app's export endpoint** (service key stays inside the app
runtime — preferred when Lovable hosts the Supabase integration):

```bash
export LOVABLE_EXPORT_URL="https://<app-domain>"
export LOVABLE_SYNC_TOKEN="<shared-secret>"   # must equal SYNC_EXPORT_TOKEN server-side
# SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not needed in this mode
npx tsx scripts/supabase-to-mariadb.ts
```

Subset sync: `SUPABASE_TABLES="sales,sale_items,payments"`.

## Caveats

- Full scan every run (no incremental cursor yet). Fine for current volumes;
  add `updated_at`-based filtering if tables grow large.
- Destination columns are all `LONGTEXT` — this is a reporting replica, not a
  typed schema. Queries needing real types should cast or use views.
- The sync is **one direction** (Supabase → MariaDB). It does not write back
  to Supabase, so it cannot create bidirectional sync by itself.
