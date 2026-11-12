import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import { campYearEvent } from "./camp-year-event";

const dialect = new PgDialect();

function executor(rows: Record<string, unknown>[]) {
  const execute = vi.fn(async (_query: SQL) => rows);
  return { tx: { execute } as unknown as Parameters<typeof campYearEvent>[0], execute };
}

describe("campYearEvent", () => {
  it("returns missing when the year has no camp-year mapping", async () => {
    const { tx } = executor([]);
    await expect(campYearEvent(tx, "org-1", 2024)).resolves.toEqual({ status: "missing" });
  });

  it("returns the mapped event with its status", async () => {
    const { tx } = executor([
      { status: "mapped", blocking_reason: null, event_id: "ev-1", event_name: "Burn 2024", event_status: "archived" },
    ]);
    await expect(campYearEvent(tx, "org-1", 2024)).resolves.toEqual({
      status: "mapped",
      event: { id: "ev-1", name: "Burn 2024", status: "archived" },
    });
  });

  it("returns blocked with the mapping's reason when it is unresolved", async () => {
    const { tx } = executor([
      {
        status: "unresolved",
        blocking_reason: "two_events_in_year",
        event_id: null,
        event_name: null,
        event_status: null,
      },
    ]);
    await expect(campYearEvent(tx, "org-1", 2024)).resolves.toEqual({
      status: "blocked",
      reason: "two_events_in_year",
    });
  });

  it("returns blocked when a mapped row points at no event in the org", async () => {
    const { tx } = executor([
      { status: "mapped", blocking_reason: null, event_id: null, event_name: null, event_status: null },
    ]);
    await expect(campYearEvent(tx, "org-1", 2024)).resolves.toEqual({
      status: "blocked",
      reason: "camp_year_event_mapping_unresolved",
    });
  });

  it("returns blocked when the year has more than one camp-year mapping row", async () => {
    const mapped = { status: "mapped", blocking_reason: null, event_name: "Burn 2024", event_status: "active" };
    const { tx, execute } = executor([
      { ...mapped, event_id: "ev-1" },
      { ...mapped, event_id: "ev-2" },
    ]);
    await expect(campYearEvent(tx, "org-1", 2024)).resolves.toEqual({
      status: "blocked",
      reason: "camp_year_event_mapping_duplicated",
    });
    expect(dialect.sqlToQuery(execute.mock.calls[0][0]).sql).toContain("LIMIT 2");
  });

  it("reads the camp-year mapping only, never event start dates", async () => {
    const { tx, execute } = executor([]);
    await campYearEvent(tx, "org-1", 2024);
    const query = dialect.sqlToQuery(execute.mock.calls[0][0]);
    expect(query.sql).toContain("event_migration_mappings");
    expect(query.sql).toContain("source_table = 'camp_years'");
    expect(query.sql).not.toMatch(/start_date/);
    expect(query.params).toEqual(["org-1", "2024"]);
  });
});
