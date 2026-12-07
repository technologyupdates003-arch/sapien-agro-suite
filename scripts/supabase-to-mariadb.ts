/**
 * Supabase → MariaDB sync runner.
 *
 * Usage:
 *   SUPABASE_URL=https://<project>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=... \
 *
 *   — or, to pull through the app's export endpoint instead (service key
 *   stays inside the app runtime):
 *   LOVABLE_EXPORT_URL=https://<app-domain> LOVABLE_SYNC_TOKEN=... \
 *   MARIADB_HOST=127.0.0.1 MARIADB_PORT=3306 \
 *   MARIADB_USER=... MARIADB_PASSWORD=... MARIADB_DATABASE=... \
 *   npx tsx scripts/supabase-to-mariadb.ts
 *
 * Optional: SUPABASE_TABLES="sales,products" to sync a subset.
 * Never commit real credentials. See docs/SUPABASE_SYNC.md.
 */
import { createPool } from "mysql2/promise";
import { LovableExportClient } from "../src/bridge/lovable-export";
import {
  SupabaseRestClient,
  syncSupabaseToMariaDb,
  type RowSource,
} from "../src/bridge/supabase-sync";

const DEFAULT_TABLES = [
  "audit_logs",
  "branches",
  "credit_payments",
  "customers",
  "deliveries",
  "expense_categories",
  "expenses",
  "offline_queue",
  "payments",
  "product_categories",
  "products",
  "product_stock",
  "profiles",
  "purchase_items",
  "purchase_order_items",
  "purchase_orders",
  "purchase_payments",
  "purchases",
  "sale_items",
  "sales",
  "shifts",
  "stock_inventory",
  "stock_movements",
  "stores",
  "suppliers",
  "transfer_items",
  "transfers",
  "trips",
  "user_roles",
  "vehicles",
];

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name}`);
    process.exit(2);
  }
  return value;
}

let source: RowSource;
if (process.env.LOVABLE_EXPORT_URL) {
  source = new LovableExportClient({
    baseUrl: process.env.LOVABLE_EXPORT_URL,
    token: required("LOVABLE_SYNC_TOKEN"),
  });
  console.log(`Source: app export endpoint ${process.env.LOVABLE_EXPORT_URL}`);
} else {
  source = new SupabaseRestClient({
    url: required("SUPABASE_URL"),
    serviceKey: required("SUPABASE_SERVICE_ROLE_KEY"),
  });
  console.log("Source: Supabase REST (service role)");
}

const port = Number(process.env.MARIADB_PORT ?? "3306");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("MARIADB_PORT must be an integer between 1 and 65535.");
  process.exit(2);
}

const pool = createPool({
  host: required("MARIADB_HOST"),
  port,
  user: required("MARIADB_USER"),
  password: required("MARIADB_PASSWORD"),
  database: required("MARIADB_DATABASE"),
  connectionLimit: Number(process.env.MARIADB_CONNECTION_LIMIT ?? "4"),
  waitForConnections: true,
});

const tables = (process.env.SUPABASE_TABLES ?? "")
  .split(",")
  .map((t) => t.trim())
  .filter(Boolean);
const tableList = tables.length > 0 ? tables : DEFAULT_TABLES;

try {
  const results = await syncSupabaseToMariaDb({
    source,
    db: pool,
    tables: tableList,
    tablePrefix: process.env.SUPABASE_TABLE_PREFIX ?? "sb_",
  });
  console.log("Supabase → MariaDB sync finished.");
  let failed = 0;
  for (const r of results) {
    if (r.error) {
      failed += 1;
      console.log(`  FAIL ${r.table}: ${r.error}`);
    } else {
      console.log(`  ok   ${r.table}: ${r.rows} rows`);
    }
  }
  if (failed > 0) process.exitCode = 1;
} finally {
  await pool.end();
}
