-- Sapien POS data bridge — MariaDB destination schema
--
-- This file documents the full destination schema. `bridge_sync_state` is
-- created automatically by the importer (MariaDbStateStore.ensureSchema) and is
-- included here for reference/provisioning. Destination tables themselves are
-- created dynamically from the bridge manifest allow-list, so they cannot be
-- fully declared ahead of time.
--
-- Apply only to the confirmed destination database. Do NOT run against any
-- production system until the destination is explicitly confirmed.

CREATE TABLE IF NOT EXISTS bridge_sync_state (
  table_name VARCHAR(64) NOT NULL PRIMARY KEY,
  cursor VARCHAR(255) NULL,
  pending_request_id VARCHAR(64) NULL,
  batch_id VARCHAR(255) NULL,
  pending_cursor_out VARCHAR(255) NULL,
  pending_has_more TINYINT(1) NULL,
  pending_rows_count INT NULL,
  rows_imported BIGINT NOT NULL DEFAULT 0,
  batches_imported BIGINT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  last_error TEXT NULL,
  last_success_at DATETIME(6) NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Status values for bridge_sync_state.status:
--   pending | fetching | applying | awaiting_ack | failed | blocked | complete
--
-- Check sync progress with:
--   SELECT table_name, status, cursor, rows_imported, batches_imported,
--          failed_count, last_error, last_success_at
--   FROM bridge_sync_state ORDER BY table_name;
