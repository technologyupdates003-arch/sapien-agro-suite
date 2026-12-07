# Sapien data bridge

- [x] Implement a server-side manifest-driven importer with safe field allow-listing, FK order, pagination, retries, idempotent acknowledgements, and MariaDB upserts.
- [x] Add MariaDB destination schema and durable per-table `bridge_sync_state` checkpoints; leave the app status UI out to preserve the unchanged API contract.
- [x] Add mock-only tests for ordering, pagination, retries, replay, acknowledgements, and partial recovery.
- [x] Add Qoder integration documentation; package the docs without credentials. Keep status viewing in MariaDB until the bridge contract includes a read endpoint.
- [ ] Keep live connectivity and any production transfer disabled until the destination is explicitly confirmed.
