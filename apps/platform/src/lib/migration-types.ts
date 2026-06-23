/**
 * Shared, framework-agnostic types for the migration wizard's source-connection
 * step. Kept free of `"use server"` / `"use client"` so the server action, the
 * client panel, and the wizard reducer can all import them across the RSC boundary.
 */

/** Row count for a single source table, shown in the connection preview. */
export interface SourceTableCount {
  name: string;
  count: number;
}

/** Result of a successful source connection, held in wizard state. */
export interface ConnectionInfo {
  /** Opaque, encrypted handle for the source credentials — never the raw key. */
  sessionHandle: string;
  tables: SourceTableCount[];
}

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
