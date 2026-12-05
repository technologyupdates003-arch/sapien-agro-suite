## Sapien POS data bridge

Implement the uploaded bridge contract as a server-side MariaDB importer, test it with mocked HTTP and database adapters, and document the setup for Qoder. Keep all bridge and database credentials out of browser code, source files, logs, and the documentation ZIP. Do not connect to a real destination or transfer production data until the destination is explicitly confirmed.

### User-facing result

- An admin-only sync status screen reads only `bridge_sync_state` from MariaDB through a bearer-protected status endpoint.
- A server-side importer validates the manifest, imports only approved tables and fields in foreign-key order, upserts by source `id`, checkpoints each batch durably, and handles retries/acknowledgements idempotently.
- A MariaDB schema and Qoder guide explain setup, secret handling, manual execution, and the status endpoint. A ZIP contains documentation and schema only, without credentials.
- Mock-only tests cover dependency ordering, pagination, rate/server retries, idempotent replay, acknowledgement lifecycle, and recovery after partial failure.

### Technical approach

- Keep MariaDB connectivity in a standalone Node-side importer; do not bundle a MariaDB TCP driver into the Cloudflare Worker app runtime.
- Use injected HTTP and persistence adapters so protocol tests never contact the supplied bridge or production data.
- Add `GET /sync-state` to the bridge documentation as the secure read path required by the admin screen; only the backend calls it and holds its bearer token.
- Create the MariaDB destination state schema as a deliverable; do not apply it to a real destination without explicit confirmation and connection details.
- Update the app route, navigation, and server-side authorization using existing admin roles; expose no imported rows or secrets in the status screen.
- Record the project architecture in `AGENTS.md` and keep `roadmap.md` current.
