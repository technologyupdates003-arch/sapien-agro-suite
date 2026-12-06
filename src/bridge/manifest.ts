import { BridgeImportError } from "./types";
import type { BridgeField, BridgeManifest, BridgeTable } from "./types";

const IDENTIFIER = /^[a-z][a-z0-9_]{0,63}$/;
const SUPPORTED_TYPES = new Set([
  "uuid",
  "text",
  "varchar",
  "character varying",
  "char",
  "character",
  "boolean",
  "smallint",
  "integer",
  "bigint",
  "numeric",
  "decimal",
  "real",
  "double precision",
  "date",
  "time",
  "timestamp",
  "timestamp with time zone",
  "timestamptz",
  "json",
  "jsonb",
  "bytea",
  "enum",
  "user-defined",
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

function parseField(value: unknown, tableName: string): BridgeField {
  if (!isRecord(value)) throw new BridgeImportError(`Invalid field definition in table ${tableName}.`);

  const name = validateIdentifier(value.name, `field name for ${tableName}`);
  if (typeof value.data_type !== "string") {
    throw new BridgeImportError(`Field ${tableName}.${name} has no supported data type.`);
  }
  const dataType = value.data_type.trim().toLowerCase();
  if (!SUPPORTED_TYPES.has(dataType)) {
    throw new BridgeImportError(`Field ${tableName}.${name} uses an unsupported data type.`);
  }
  if (typeof value.nullable !== "boolean") {
    throw new BridgeImportError(`Field ${tableName}.${name} has no nullability rule.`);
  }

  const field: BridgeField = { name, data_type: dataType, nullable: value.nullable };
  if (value.max_length !== undefined) {
    if (!Number.isInteger(value.max_length) || Number(value.max_length) < 1 || Number(value.max_length) > 16383) {
      throw new BridgeImportError(`Field ${tableName}.${name} has an invalid maximum length.`);
    }
    field.max_length = Number(value.max_length);
  }
  if (value.precision !== undefined) {
    if (!Number.isInteger(value.precision) || Number(value.precision) < 1 || Number(value.precision) > 65) {
      throw new BridgeImportError(`Field ${tableName}.${name} has invalid precision.`);
    }
    field.precision = Number(value.precision);
  }
  if (value.scale !== undefined) {
    if (!Number.isInteger(value.scale) || Number(value.scale) < 0 || Number(value.scale) > 30) {
      throw new BridgeImportError(`Field ${tableName}.${name} has invalid scale.`);
    }
    field.scale = Number(value.scale);
  }
  if (field.scale !== undefined && field.precision !== undefined && field.scale > field.precision) {
    throw new BridgeImportError(`Field ${tableName}.${name} has an invalid precision/scale pair.`);
  }
  return field;
}

function parseTable(value: unknown): BridgeTable {
  if (!isRecord(value)) throw new BridgeImportError("Invalid table definition in bridge manifest.");
  const name = validateIdentifier(value.name, "table name");
  if (!Array.isArray(value.fields) || value.fields.length === 0) {
    throw new BridgeImportError(`Table ${name} has no approved fields.`);
  }
  const fields = value.fields.map((field) => parseField(field, name));
  const fieldNames = new Set(fields.map((field) => field.name));
  if (fieldNames.size !== fields.length) throw new BridgeImportError(`Table ${name} has duplicate fields.`);
  const idField = fields.find((field) => field.name === "id");
  if (!idField || idField.nullable) throw new BridgeImportError(`Table ${name} must have a required id field.`);

  if (!Array.isArray(value.depends_on) || !value.depends_on.every((dependency) => typeof dependency === "string")) {
    throw new BridgeImportError(`Table ${name} has invalid dependencies.`);
  }
  const dependsOn = value.depends_on.map((dependency) => validateIdentifier(dependency, `dependency for ${name}`));
  if (new Set(dependsOn).size !== dependsOn.length || dependsOn.includes(name)) {
    throw new BridgeImportError(`Table ${name} has duplicate or circular self-dependencies.`);
  }

  const mutationTracking = value.mutation_tracking;
  if (
    mutationTracking !== "append_only" &&
    mutationTracking !== "updated_at" &&
    mutationTracking !== "created_at_only" &&
    mutationTracking !== "snapshot" &&
    mutationTracking !== "none"
  ) {
    throw new BridgeImportError(`Table ${name} has an unsupported mutation_tracking value.`);
  }

  return { name, fields, depends_on: dependsOn, mutation_tracking: mutationTracking };
}

export function parseManifest(value: unknown): BridgeManifest {
  if (!isRecord(value) || value.contract_version !== "1.0.0") {
    throw new BridgeImportError("Bridge manifest contract version is missing or unsupported.");
  }
  if (!Array.isArray(value.tables) || value.tables.length === 0) {
    throw new BridgeImportError("Bridge manifest contains no approved tables.");
  }
  const tables = value.tables.map(parseTable);
  const tableNames = new Set(tables.map((table) => table.name));
  if (tableNames.size !== tables.length) throw new BridgeImportError("Bridge manifest contains duplicate tables.");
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

  return { contract_version: "1.0.0", tables, limits: { max_batch_size: maxBatchSize } };
}

export function orderTablesByDependencies(tables: BridgeTable[]): BridgeTable[] {
  const byName = new Map(tables.map((table) => [table.name, table]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: BridgeTable[] = [];

  const visit = (table: BridgeTable) => {
    if (visited.has(table.name)) return;
    if (visiting.has(table.name)) throw new BridgeImportError("Bridge manifest contains a dependency cycle.");
    visiting.add(table.name);
    for (const dependencyName of table.depends_on) {
      const dependency = byName.get(dependencyName);
      if (!dependency) throw new BridgeImportError(`Table ${table.name} depends on an unlisted table.`);
      visit(dependency);
    }
    visiting.delete(table.name);
    visited.add(table.name);
    ordered.push(table);
  };

  for (const table of tables) visit(table);
  return ordered;
}

export function approvedRow(table: BridgeTable, value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new BridgeImportError(`Export for ${table.name} contains a non-object row.`);
  const id = value.id;
  if (typeof id !== "string" || id.trim().length === 0) {
    throw new BridgeImportError(`Export for ${table.name} contains a row without a valid id.`);
  }

  const row: Record<string, unknown> = {};
  for (const field of table.fields) {
    const fieldValue = value[field.name];
    if (fieldValue === undefined) {
      if (!field.nullable && field.name !== "id") {
        throw new BridgeImportError(`Export for ${table.name} is missing a required approved field.`);
      }
      continue;
    }
    if (fieldValue === null && !field.nullable) {
      throw new BridgeImportError(`Export for ${table.name} has null in a required approved field.`);
    }
    row[field.name] = fieldValue;
  }
  row.id = id;
  return row;
}