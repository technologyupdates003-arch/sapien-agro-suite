/**
 * Server-side Sapien POS data bridge importer.
 *
 * Usage:
 *   BRIDGE_BASE_URL=https://bridge.example.com \
 *   BRIDGE_TOKEN=... \
 *   MARIADB_HOST=... MARIADB_PORT=3306 MARIADB_USER=... MARIADB_PASSWORD=... MARIADB_DATABASE=... \
 *   npx tsx scripts/bridge-import.ts
 *
 * Optional: MARIADB_CONNECTION_LIMIT (default 4), BRIDGE_MAX_BATCHES_PER_TABLE.
 * Never commit real credentials. See docs/BRIDGE_QODER.md.
 */
import { BridgeImporter } from "../src/bridge/importer";
import { HttpBridgeClient } from "../src/bridge/client";
import { createMariaDbBridgeStores } from "../src/bridge/mariadb";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(2);
  }
  return value;
}

const baseUrl = required("BRIDGE_BASE_URL");
const token = required("BRIDGE_TOKEN");
const port = Number(process.env.MARIADB_PORT ?? "3306");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("MARIADB_PORT must be an integer between 1 and 65535.");
  process.exit(2);
}

const api = new HttpBridgeClient({ baseUrl, token });
const { stateStore, destination, close } = await createMariaDbBridgeStores({
  host: required("MARIADB_HOST"),
  port,
  user: required("MARIADB_USER"),
  password: required("MARIADB_PASSWORD"),
  database: required("MARIADB_DATABASE"),
  connectionLimit: process.env.MARIADB_CONNECTION_LIMIT
    ? Number(process.env.MARIADB_CONNECTION_LIMIT)
    : undefined,
});

const importer = new BridgeImporter({
  api,
  stateStore,
  destination,
  maxBatchesPerTable: process.env.BRIDGE_MAX_BATCHES_PER_TABLE
    ? Number(process.env.BRIDGE_MAX_BATCHES_PER_TABLE)
    : undefined,
});

try {
  const summary = await importer.run();
  console.log("Bridge import finished.");
  console.log(`  tables: ${summary.tableCount}`);
  console.log(`  rows imported this run: ${summary.importedRows}`);
  console.log(`  batches imported this run: ${summary.importedBatches}`);
  if (summary.failedTables.length > 0) {
    console.log(`  failed tables: ${summary.failedTables.join(", ")}`);
  }
  if (summary.blockedTables.length > 0) {
    console.log(`  blocked tables: ${summary.blockedTables.join(", ")}`);
  }
  if (summary.failedTables.length > 0 || summary.blockedTables.length > 0) {
    process.exitCode = 1;
  }
} finally {
  await close();
}
