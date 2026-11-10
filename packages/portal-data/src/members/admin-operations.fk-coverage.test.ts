import * as schema from "@playa-os/db/schema";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

const { PROFILE_DELETE_NULLED_COLUMNS, PROFILE_DELETE_REMOVED_ROWS } = await import("./admin-operations");

/**
 * Guards `deleteCampProfile`'s hand-listed FK tables against the Drizzle schema: a new
 * NO ACTION / RESTRICT FK to `profiles` that is not listed makes member delete fail at
 * runtime with a foreign-key violation.
 */
interface ForeignKeyEdge {
  table: string;
  column: string;
  target: string;
  onDelete: string;
  notNull: boolean;
}

// Widen to unknown: the predicate narrows any schema export (tables, enums, views) to a table.
const edges: ForeignKeyEdge[] = Object.values(schema as Record<string, unknown>)
  .filter((value): value is PgTable => value instanceof PgTable)
  .flatMap((table) => {
    const config = getTableConfig(table);
    return config.foreignKeys.flatMap((fk) => {
      const ref = fk.reference();
      const target = getTableConfig(ref.foreignTable).name;
      return ref.columns.flatMap((column, index) => {
        if (ref.columns.length > 1 && (target !== "profiles" || ref.foreignColumns[index]?.name !== "id")) return [];
        return [
          {
            table: config.name,
            column: column.name,
            target,
            onDelete: fk.onDelete ?? "no action",
            notNull: column.notNull,
          },
        ];
      });
    });
  });

const key = (table: string, column: string) => `${table}.${column}`;
const blocksDelete = (edge: ForeignKeyEdge) => edge.onDelete === "no action" || edge.onDelete === "restrict";
const profileEdges = edges.filter((edge) => edge.target === "profiles" && edge.table !== "profiles");
const nulled = new Set(PROFILE_DELETE_NULLED_COLUMNS.map(([table, column]) => key(table, column)));
const removed = new Set(PROFILE_DELETE_REMOVED_ROWS.map(([table, column]) => key(table, column)));

/** Restrictive FKs into tables that cascade from `profiles`, and what keeps them from blocking the delete. */
const SECOND_ORDER_HANDLED: Record<string, string> = {
  "interview_bookings.interviewer_id": "deleteCampProfile refuses members with interviewer booking history",
};

describe("deleteCampProfile FK coverage", () => {
  it("reads the profile FKs from the schema", () => {
    expect(profileEdges.length).toBeGreaterThan(20);
  });

  it("clears every NO ACTION / RESTRICT foreign key to profiles", () => {
    const uncovered = profileEdges
      .filter(blocksDelete)
      .map((edge) => key(edge.table, edge.column))
      .filter((column) => !nulled.has(column) && !removed.has(column));
    expect(uncovered).toEqual([]);
  });

  it("lists only real profile FK columns", () => {
    const known = new Set(profileEdges.map((edge) => key(edge.table, edge.column)));
    expect([...nulled, ...removed].filter((column) => !known.has(column))).toEqual([]);
  });

  it("only nulls nullable columns", () => {
    const notNullColumns = profileEdges.filter((edge) => edge.notNull).map((edge) => key(edge.table, edge.column));
    expect(notNullColumns.filter((column) => nulled.has(column))).toEqual([]);
  });

  it("does not block on restrictive FKs into tables the profile delete cascades to", () => {
    const cascaded = new Set(
      profileEdges
        .filter((edge) => edge.onDelete === "cascade" && !nulled.has(key(edge.table, edge.column)))
        .map((edge) => edge.table),
    );
    const blocking = edges
      // A self-reference (refresh_tokens.parent_id) is removed by the same cascade.
      .filter((edge) => cascaded.has(edge.target) && edge.table !== edge.target && blocksDelete(edge))
      .map((edge) => key(edge.table, edge.column))
      .filter((column) => !(column in SECOND_ORDER_HANDLED) && !nulled.has(column) && !removed.has(column));
    expect(blocking).toEqual([]);
    const handled = edges.filter((edge) => key(edge.table, edge.column) in SECOND_ORDER_HANDLED);
    expect(handled.map((edge) => [key(edge.table, edge.column), cascaded.has(edge.target)])).toEqual(
      Object.keys(SECOND_ORDER_HANDLED).map((column) => [column, true]),
    );
  });
});
