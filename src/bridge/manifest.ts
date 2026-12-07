import { BridgeImportError } from "./types";
import type { BridgeManifest, BridgeTable, MutationTracking } from "./types";

const IDENTIFIER = /^[a-z][a-z0-9_]{0,63}$/;
const MUTATION_TRACKING = new Set<MutationTracking>([
  "append_only",
  "updated_at",
  "created_at",
  "created_at_only",
  "snapshot",
  "none",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validateIdentifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !IDENTIFIER.test(value)) {
    throw new BridgeImportError(`Invalid ${label} in bridge manifest.`);
  }
  return value;
}

function validateIdentifierList(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === "string")) {
    throw new BridgeImportError(`Invalid ${label} in bridge manifest.`);
  }
  return value.map((entry) => validateIdentifier(entry, label));
}

function parseTable(value: unknown): BridgeTable {
  if (!isRecord(value)) throw new BridgeImportError("Invalid table definition in bridge manifest.");
  const name = validateIdentifier(value.name, "table name");

  const fields = validateIdentifierList(value.fields, `fields for ${name}`);
  if (fields.length === 0) throw new BridgeImportError(`Table ${name} has no approved fields.`);
  if (new Set(fields).size !== fields.length) {
    throw new BridgeImportError(`Table ${name} has duplicate fields.`);
  }
  if (!fields.includes("id")) {
    throw new BridgeImportError(`Table ${name} must include the id field.`);
  }

  const dependsOn = validateIdentifierList(value.depends_on ?? [], `dependencies for ${name}`);
  if (new Set(dependsOn).size !== dependsOn.length || dependsOn.includes(name)) {
    throw new BridgeImportError(`Table ${name} has duplicate or circular self-dependencies.`);
  }

  if (typeof value.mutation_tracking !== "string" || !MUTATION_TRACKING.has(value.mutation_tracking as MutationTracking)) {
    throw new BridgeImportError(`Table ${name} has an unsupported mutation_tracking value.`);
  }

  const table: BridgeTable = {
    name,
    fields,
    depends_on: dependsOn,
    mutation_tracking: value.mutation_tracking as MutationTracking,
  };
  if (value.cursor_column !== undefined) {
    table.cursor_column = validateIdentifier(value.cursor_column, `cursor column for ${name}`);
  }
  return table;
}

export function parseManifest(value: unknown): BridgeManifest {
  // The bridge wraps payloads in a { data: ... } envelope.
  if (isRecord(value) && "data" in value) value = value.data;
  if (!isRecord(value) || value.contract_version !== "1.0.0") {
    throw new BridgeImportError("Bridge manifest contract version is missing or unsupported.");
  }
  if (!Array.isArray(value.tables) || value.tables.length === 0) {
    throw new BridgeImportError("Bridge manifest contains no approved tables.");
  }
  const tables = value.tables.map(parseTable);
  const tableNames = new Set(tables.map((table) => table.name));
  if (tableNames.size !== tables.length) {
    throw new BridgeImportError("Bridge manifest contains duplicate tables.");
  }
  for (const table of tables) {
    for (const dependency of table.depends_on) {
      if (!tableNames.has(dependency)) {
        throw new BridgeImportError(`Table ${table.name} depends on an unlisted table.`);
      }
    }
  }

  if (!isRecord(value.limits) || !Number.isInteger(value.limits.max_batch_size)) {
    throw new BridgeImportError("Bridge manifest has invalid batch limits.");
  }
  const maxBatchSize = Number(value.limits.max_batch_size);
  if (maxBatchSize < 1 || maxBatchSize > 10000) {
    throw new BridgeImportError("Bridge manifest maximum batch size is outside the supported range.");
  }

  const manifest: BridgeManifest = {
    contract_version: "1.0.0",
    tables,
    limits: { max_batch_size: maxBatchSize },
  };
  if (typeof value.api_version === "string") manifest.api_version = value.api_version;
  if (typeof value.generated_at === "string") manifest.generated_at = value.generated_at;
  if (Number.isInteger(value.limits.default_batch_size)) {
    manifest.limits.default_batch_size = Number(value.limits.default_batch_size);
  }
  return manifest;
}

export function orderTablesByDependencies(tables: BridgeTable[]): BridgeTable[] {
  const byName = new Map(tables.map((table) => [table.name, table]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: BridgeTable[] = [];

  const visit = (table: BridgeTable) => {
    if (visited.has(table.name)) return;
    if (visiting.has(table.name)) {
      throw new BridgeImportError("Bridge manifest contains a dependency cycle.");
    }
    visiting.add(table.name);
    for (const dependencyName of table.depends_on) {
      const dependency = byName.get(dependencyName);
      if (!dependency) {
        throw new BridgeImportError(`Table ${table.name} depends on an unlisted table.`);
      }
      visit(dependency);
    }
    visiting.delete(table.name);
    visited.add(table.name);
    ordered.push(table);
  };

  for (const table of tables) visit(table);
  return ordered;
}

/**
 * Reduce an exported row to the manifest-approved field allow-list.
 * Rows without a usable string id are rejected; everything else is dropped.
 */
export function approvedRow(table: BridgeTable, value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new BridgeImportError(`Export for ${table.name} contains a non-object row.`);
  }
  const id = value.id;
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new BridgeImportError(`Export for ${table.name} contains a row without a valid id.`);
  }

  const row: Record<string, unknown> = { id };
  for (const field of table.fields) {
    if (field === "id") continue;
    const fieldValue = value[field];
    if (fieldValue !== undefined) row[field] = fieldValue;
  }
  return row;
}
