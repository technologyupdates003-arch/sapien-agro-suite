# Sapien POS Data Bridge — MariaDB Importer

Server-side importer that pulls approved POS data from the Sapien bridge API
and upserts it into a MariaDB destination. All bridge and database credentials
stay server-side; nothing here runs in the browser.

## Components

| Piece | Location |
| --- | --- |
| Bridge HTTP client (manifest, export, ack) | `src/bridge/client.ts` |
| Manifest parser / field allow-list / FK ordering | `src/bridge/manifest.ts` |
| Importer state machine (fetch → apply → ack → checkpoint) | `src/bridge/importer.ts` |
| MariaDB adapters (`bridge_sync_state` + destination tables) | `src/bridge/mariadb.ts` |
| CLI entrypoint | `scripts/bridge-import.ts` |
| Destination schema reference | `bridge/mariadb-schema.sql` |
| Mock-only tests | `src/bridge/importer.test.ts` |

## How it works

1. `GET /manifest` is fetched and validated. Only approved tables/fields are
   imported, in `depends_on` foreign-key order.
2. For each table, batches are pulled via `GET /exports/{table}?cursor=…&request_id=…`
   with `limit = manifest.limits.max_batch_size`.
3. Each batch is written with `INSERT … ON DUPLICATE KEY UPDATE` keyed on `id`,
   so replays are idempotent.
4. After a successful upsert the importer calls
   `POST /batches/{batch_id}/ack` with `ack_status=applied`.
5. Progress is checkpointed in `bridge_sync_state` after **every** state
   transition (fetching → applying → awaiting_ack → pending/complete), so a
   crash mid-batch resumes safely:
   - If the bridge already recorded `applied`, the importer finalizes locally
     without re-fetching or re-writing.
   - Otherwise it replays the same `request_id`, which returns the same batch.
6. A table whose dependency failed is marked `blocked` and skipped; other
   tables continue. Tables already `complete` are not refetched.

## Setup (Qoder / operator)

1. Create the destination MariaDB database and a dedicated user:

   ```sql
   CREATE DATABASE sapien_pos CHARACTER SET utf8mb4;
   CREATE USER 'sapien_bridge'@'%' IDENTIFIED BY '<strong-password>';
   GRANT SELECT, INSERT, UPDATE, CREATE, ALTER ON sapien_pos.* TO 'sapien_bridge'@'%';
   ```

   `bridge_sync_state` is created automatically on first run (see
   `bridge/mariadb-schema.sql`). Destination tables are created from the
   manifest allow-list at runtime.

2. Export credentials **only** in the shell environment — never in files,
   logs, the repo, or browser code:

   ```bash
   export BRIDGE_BASE_URL="https://<bridge-host>"   # HTTPS required (HTTP only for localhost)
   export BRIDGE_TOKEN="<bearer-token>"
   export MARIADB_HOST="<host>" MARIADB_PORT="3306"
   export MARIADB_USER="sapien_bridge" MARIADB_PASSWORD="<password>"
   export MARIADB_DATABASE="sapien_pos"
   ```

3. Install dependencies and run:

   ```bash
   npm install
   npx tsx scripts/bridge-import.ts
   ```

   Optional: `MARIADB_CONNECTION_LIMIT` (default 4),
   `BRIDGE_MAX_BATCHES_PER_TABLE` (safety cap per run).

   Re-run the script any time to resume — completed tables are skipped and
   in-flight batches resume from `bridge_sync_state`.

## Checking sync status

Status lives only in MariaDB (the bridge contract has no status read
endpoint):

```sql
SELECT table_name, status, cursor, rows_imported, batches_imported,
       failed_count, last_error, last_success_at
FROM bridge_sync_state
ORDER BY table_name;
```

`status` is one of `pending`, `fetching`, `applying`, `awaiting_ack`,
`failed`, `blocked`, `complete`.

## Tests

```bash
npm test        # vitest, mock-only — never touches the real bridge or DB
```

Covers dependency ordering, pagination, retry/idempotent replay,
acknowledgement lifecycle, recovery after partial failure, field allow-listing,
and dependency blocking.

## Safety rules

- Do **not** point this at a production destination or enable live transfer
  until the destination is explicitly confirmed.
- The importer refuses non-HTTPS bridge URLs (except loopback) and rejects
  manifests with unsafe identifiers or unsupported types.
- Secrets must never be committed; `.env`-style files stay out of the repo.
