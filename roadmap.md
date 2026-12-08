# Sapien data bridge

- [ ] Resolve the current preview typecheck errors reported in bridge tests, ERP RPC wrappers, POS, credits, purchasing, suppliers, supplier dashboard, and the root route.
- [x] Implement a server-side manifest-driven importer with safe field allow-listing, FK order, pagination, retries, idempotent acknowledgements, and MariaDB upserts.
- [x] Add MariaDB destination schema and durable per-table `bridge_sync_state` checkpoints; leave the app status UI out to preserve the unchanged API contract.
- [x] Add mock-only tests for ordering, pagination, retries, replay, acknowledgements, and partial recovery.
- [x] Add Qoder integration documentation; package the docs without credentials. Keep status viewing in MariaDB until the bridge contract includes a read endpoint.
- [ ] Keep live connectivity and any production transfer disabled until the destination is explicitly confirmed.
- [ ] Prepare SQLite seed data from the current database for the user's import; no full database export has been created yet.
