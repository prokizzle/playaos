/**
 * Shared, framework-agnostic types for the migration wizard's source-connection
 * step. Kept free of `"use server"` / `"use client"` so the server action, the
 * client panel, and the wizard reducer can all import them across the RSC boundary.
 */

/** Row count for a single discovered source table (null if the count couldn't be read). */
export interface SourceTableCount {
  name: string;
  count: number | null;
}

/** Result of a successful source connection, held in wizard state. */
export interface ConnectionInfo {
  /** Opaque, encrypted handle for the source credentials — never the raw key. */
  sessionHandle: string;
  /** Discovered source tables (capped at the preview limit) with their row counts. */
  tables: SourceTableCount[];
  /** Total number of tables discovered in the source, before the preview cap. */
  totalTableCount: number;
  /** True when `tables` is a capped subset of all discovered tables. */
  truncated: boolean;
}

/** A single source column, parsed from the PostgREST OpenAPI definition. */
export interface SourceColumn {
  name: string;
  /** JSON-schema type from the OpenAPI property (e.g. "string", "integer"); "unknown" if absent. */
  type: string;
  /** True when the column is not in the table's OpenAPI `required` list. */
  nullable: boolean;
  /** OpenAPI `format` when present (e.g. "uuid", "timestamp with time zone", "citext"). */
  format?: string;
}

/** A source table with its full column list — the LHS contract the field mapper maps from. */
export interface SourceTableSchema {
  name: string;
  columns: SourceColumn[];
}

/** Discriminated result of the full-schema read (uncapped). */
export type SourceSchemaResult = { ok: true; tables: SourceTableSchema[] } | { ok: false; error: string };

/**
 * The full-schema read as the client sees it: `orgId` is bound server-side (via `.bind`), so the
 * map-fields panel passes only the sealed session handle. Passed as a prop for isolated testing.
 */
export type GetSourceSchemaAction = (sessionHandle: string) => Promise<SourceSchemaResult>;

/** Client-supplied input to the connect server action (orgId is bound server-side). */
export interface MigrationConnectInput {
  projectUrl: string;
  serviceRoleKey: string;
}

/** Discriminated result of the connect server action. */
export type ConnectResult = { ok: true; connection: ConnectionInfo } | { ok: false; error: string };

/**
 * The connect action as the client sees it: `orgId` is already bound server-side
 * (via `.bind`), so the client only supplies {@link MigrationConnectInput}. Passed to
 * the panel as a prop for isolated testing.
 */
export type ConnectMigrationSourceAction = (input: MigrationConnectInput) => Promise<ConnectResult>;
