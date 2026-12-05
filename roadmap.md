# Sapien data bridge

- [ ] Implement a server-side manifest-driven importer with safe field allow-listing, FK order, pagination, retries, idempotent acknowledgements, and MariaDB upserts.
- [ ] Add MariaDB destination schema and durable per-table `bridge_sync_state` checkpoints; define a secure status-read path for the admin page.
- [ ] Add mock-only tests for ordering, pagination, retries, replay, acknowledgements, and partial recovery.
- [ ] Add admin-only sync status UI and Qoder integration documentation; package the docs without credentials.
- [ ] Keep live connectivity and any production transfer disabled until the destination is explicitly confirmed.