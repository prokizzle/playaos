import type { CampYearEventResolution } from "@playa-os/portal-data/settings/camp-year-event";
import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it, vi } from "vitest";

import type { IdMapWrite } from "./migration-id-map-write";
import type { MappingPlan } from "./migration-mapping-types";
import { YEAR_EVENT_MEMBER_RULES } from "./migration-participation";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";
import { TARGET_TABLE_OBJECTS } from "./migration-target-schema";
import { changedYears, EVENT_OR_YEAR_TABLES, windowEventOf, withoutEventOrYear } from "./migration-year-event";
import { WAFW_DEFAULT_PLAN } from "./wafw-default-mapping";

/**
 * playa-0i3qp.11.96: the importer gives Givebutter widgets their camp year's event. The fake target
 * applies both widget unique indexes, so a re-import after the widget event backfill (11.95) shows
 * what the database would keep.
 */

const ORG = "org-1";
const EVENT = { id: "event-2026", name: "Main Burn", status: "published" };

const widgetMapping = WAFW_DEFAULT_PLAN.tables.find((t) => t.targetTable === "givebutter_widgets");
if (!widgetMapping) throw new Error("WAFW default plan has no givebutter_widgets mapping");
const PLAN: MappingPlan = { ...WAFW_DEFAULT_PLAN, tables: [widgetMapping] };

function widget(id: string, year: number | null, tier = "base", category = "dues"): SourceRow {
  return { id, year, category, tier_key: tier, widget_id: `gb-${id}`, label: null, is_active: true };
}

/** `givebutter_widgets_legacy_category_tier_year_key` and `givebutter_widgets_event_category_tier_key`. */
function uniqueKey(row: TargetRow): string {
  return row.event_id == null
    ? `legacy:${row.org_id}:${row.category}:${row.tier_key}:${row.year}`
    : `event:${row.org_id}:${row.event_id}:${row.category}:${row.tier_key}`;
}

function fakeTarget(
  sources: SourceRow[],
  resolve: (year: number) => CampYearEventResolution,
  existing: TargetRow[] = [],
  /** Events archived between the year lookup and the insert transaction. */
  archivedAtWrite: string[] = [],
) {
  const target = [...existing];
  const resolveYearEvent = vi.fn(async (year: number) => resolve(year));
  // One map per id-map key, as `migration_id_map` scopes rows by source table.
  const recorded = new Map<string, Map<string, string>>();
  // ON CONFLICT DO NOTHING against both partial unique indexes; returns the inserted ids.
  const insert = (rows: TargetRow[]) => {
    const inserted: string[] = [];
    for (const row of rows) {
      if (target.some((t) => uniqueKey(t) === uniqueKey(row))) continue;
      target.push(row);
      inserted.push(String(row.id));
    }
    return inserted;
  };
  // The writer records id-map entries in its own transaction (playa-0i3qp.11.115).
  const record = (idMap: IdMapWrite, insertedIds: string[]) => {
    const map = recorded.get(idMap.mapKey) ?? new Map<string, string>();
    for (const e of idMap.entries) if (insertedIds.includes(e.targetId)) map.set(e.sourceUuid, e.targetId);
    recorded.set(idMap.mapKey, map);
    return insertedIds;
  };
  const writeRows = vi.fn(async (_table: string, rows: TargetRow[], idMap: IdMapWrite) => record(idMap, insert(rows)));
  const ports: RunnerPorts = {
    readSource: async () => sources,
    writeRows,
    writeYearEventRows: async (_table, rows, idMap) => {
      const archivedEventIds = [
        ...new Set(rows.map((r) => String(r.event_id)).filter((id) => archivedAtWrite.includes(id))),
      ];
      const insertedIds = record(idMap, insert(rows.filter((r) => !archivedEventIds.includes(String(r.event_id)))));
      return { insertedIds, archivedEventIds, changedYears: [] };
    },
    loadLookup: async (key) => new Map(recorded.get(key) ?? []),
    provisionAuthUsers: async () => new Map(),
    resolveYearEvent,
  };
  return { ports, target, resolveYearEvent, writeRows };
}

const matched = (event = EVENT): CampYearEventResolution => ({ status: "mapped", event });

async function run(ports: RunnerPorts) {
  const result = await runMigration(PLAN, ORG, ports);
  const table = result.tables[0];
  if (!table) throw new Error("no table result");
  return table;
}

describe("givebutter_widgets import attributes the camp year's event (playa-0i3qp.11.96)", () => {
  it("writes a year's widgets to its one event and keeps the year", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2026), widget("w2", 2026, "30", "rv_addon")], () => matched());

    const table = await run(ports);

    expect(table.status).toBe("done");
    expect(target.map((r) => [r.event_id, r.year, r.category, r.tier_key])).toEqual([
      ["event-2026", 2026, "dues", "base"],
      ["event-2026", 2026, "rv_addon", "30"],
    ]);
  });

  it("re-importing after the backfill creates no event-less duplicate", async () => {
    // The backfill moved the tier to the event; the source row was conflict-ignored on the first
    // run, so it has no id-map entry and is retried.
    const backfilled = { id: "t-1", org_id: ORG, event_id: EVENT.id, year: 2026, category: "dues", tier_key: "base" };
    const { ports, target } = fakeTarget([widget("w1", 2026)], () => matched(), [backfilled]);

    const table = await run(ports);

    expect(target.filter((r) => r.event_id == null)).toEqual([]);
    expect(target).toEqual([backfilled]);
    expect(table.inserted).toBe(0);
    expect(table.warnings).toEqual([expect.stringContaining("1 Givebutter widget(s) were not imported")]);
  });

  it("keeps a year with no event on the annual path", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2024)], () => ({ status: "missing" }));

    await run(ports);

    expect(target.map((r) => [r.event_id ?? null, r.year])).toEqual([[null, 2024]]);
  });

  it("refuses a year whose camp-year mapping is unresolved and still imports the other years", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2025), widget("w2", 2026)], (year) =>
      year === 2025 ? { status: "blocked", reason: "camp_year_event_ambiguous" } : matched(),
    );

    const table = await run(ports);

    expect(target.map((r) => r.year)).toEqual([2026]);
    expect(table.warnings).toEqual([
      "Givebutter widgets for 2025 were not imported (1 row(s)): its camp year has no usable event (camp_year_event_ambiguous).",
    ]);
  });

  it("leaves a widget annual when its year has a native event but no camp-year mapping", async () => {
    // campYearEvent reads the mapping only, so an event merely dated in 2026 resolves to `missing`.
    const { ports, target } = fakeTarget([widget("w1", 2026)], () => ({ status: "missing" }));

    await run(ports);

    expect(target.map((r) => [r.event_id ?? null, r.year])).toEqual([[null, 2026]]);
  });

  it("refuses a year whose one event is archived", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2023)], () =>
      matched({ id: "event-2023", name: "Old Burn", status: "archived" }),
    );

    const table = await run(ports);

    expect(target).toEqual([]);
    expect(table.warnings).toEqual([
      "Givebutter widgets for 2023 were not imported (1 row(s)): its event Old Burn is archived and read-only.",
    ]);
  });

  it("attaches a draft event's widgets", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2027)], () =>
      matched({ id: "event-2027", name: "Next Burn", status: "draft" }),
    );

    await run(ports);

    expect(target.map((r) => r.event_id)).toEqual(["event-2027"]);
  });

  it("resolves each year once and never an unusable year", async () => {
    const { ports, resolveYearEvent } = fakeTarget(
      [widget("w1", 2026), widget("w2", 2026, "supporter"), widget("w3", null), widget("w4", 1999)],
      () => matched(),
    );

    await run(ports);

    expect(resolveYearEvent.mock.calls).toEqual([[2026]]);
  });

  it("applies to a plan that names no row transform", async () => {
    const { rowTransform: _ignored, ...bare } = widgetMapping;
    const { ports, target } = fakeTarget([widget("w1", 2026)], () => matched());

    await runMigration({ ...PLAN, tables: [bare] }, ORG, ports);

    expect(target.map((r) => r.event_id)).toEqual(["event-2026"]);
  });

  it("drops the rows of an event archived before the insert, with the archived warning", async () => {
    const { ports, target } = fakeTarget(
      [widget("w1", 2026), widget("w2", 2024)],
      (year) => (year === 2026 ? matched() : { status: "missing" }),
      [],
      [EVENT.id],
    );

    const table = await run(ports);

    expect(target.map((r) => [r.event_id ?? null, r.year])).toEqual([[null, 2024]]);
    expect(table.inserted).toBe(1);
    expect(table.warnings).toEqual([
      "Givebutter widgets for 2026 were not imported (1 row(s)): its event Main Burn is archived and read-only.",
    ]);
  });

  it("never writes widgets through the unchecked row writer", async () => {
    const { ports, writeRows } = fakeTarget([widget("w1", 2026)], () => matched());

    await run(ports);

    expect(writeRows).not.toHaveBeenCalled();
  });

  it("sets event_id over a source event_id the plan would auto-copy", async () => {
    const { ports, target } = fakeTarget([{ ...widget("w1", 2024), event_id: "event-elsewhere" }], () => ({
      status: "missing",
    }));

    await run(ports);

    expect(target.map((r) => [r.event_id, r.year])).toEqual([[null, 2024]]);
  });

  it("strips a camelCase eventId from the row so it cannot replace the attributed event_id", async () => {
    const { ports, target } = fakeTarget([{ ...widget("w1", 2026), eventId: "event-archived" }], () => matched());

    await run(ports);

    expect(target).toHaveLength(1);
    expect(target[0]?.event_id).toBe(EVENT.id);
    expect(target[0]).not.toHaveProperty("eventId");
  });

  it("refuses a fan-out that targets givebutter_widgets, writing nothing through the unchecked writer", async () => {
    const { ports, writeRows } = fakeTarget([{ ...widget("w1", 2026), extra: "x" }], () => matched());
    const fanned = {
      ...widgetMapping,
      fanouts: [
        {
          sourceColumn: "extra",
          targetTable: "givebutter_widgets" as const,
          whenNull: "skip" as const,
          parentUserIdColumn: "org_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at" as const,
          columns: [],
        },
      ],
    };

    const result = await runMigration({ ...PLAN, tables: [fanned] }, ORG, ports);

    expect(result.tables[0]?.status).toBe("error");
    // The widget itself was written before the fan-out failed: its counts stay (22, #2512).
    expect(result.tables[0]?.error).toContain("Givebutter widgets cannot be written by a fan-out");
    expect(result.tables[0]).toMatchObject({ read: 1, writtenBeforeError: true });
    expect(writeRows).not.toHaveBeenCalled();
  });

  it.each([
    ["copies", { kind: "copy", sourceColumn: "event_id", targetColumn: "event_id" }],
    ["drops", { kind: "drop", sourceColumn: "event_id" }],
    ["sets", { kind: "constant", targetColumn: "event_id", value: "event-elsewhere" }],
    ["reads the eventId alias of", { kind: "drop", sourceColumn: "eventId" }],
  ] as const)("refuses a plan that %s event_id", async (_label, column) => {
    const { ports, target } = fakeTarget([widget("w1", 2026)], () => matched());
    const mapped = { ...widgetMapping, columns: [...widgetMapping.columns, column] };

    const result = await runMigration({ ...PLAN, tables: [mapped] }, ORG, ports);

    expect(result.tables[0]?.status).toBe("error");
    expect(result.tables[0]?.error).toBe(
      "givebutter_widgets.event_id is set by the importer from the camp year; remove its mapping",
    );
    expect(target).toEqual([]);
  });

  // A write under the alias is refused before the run, as any alias is (#2512, Copilot r4562590121).
  it.each([
    ["copies into", { kind: "copy", sourceColumn: "tier_key", targetColumn: "eventId" }],
    ["sets", { kind: "constant", targetColumn: "eventId", value: "event-elsewhere" }],
  ] as const)("refuses a plan that %s the eventId alias of event_id before anything is written", async (_l, column) => {
    const { ports, target } = fakeTarget([widget("w1", 2026)], () => matched());
    const mapped = { ...widgetMapping, columns: [...widgetMapping.columns, column] };

    await expect(runMigration({ ...PLAN, tables: [mapped] }, ORG, ports)).rejects.toMatchObject({
      reason: "column_aliased",
    });
    expect(target).toEqual([]);
  });

  it("fails the table when the port has no year event lookup", async () => {
    const { ports } = fakeTarget([widget("w1", 2026)], () => matched());

    const table = await run({ ...ports, resolveYearEvent: undefined });

    expect(table.status).toBe("error");
    expect(table.error).toBe("Givebutter widgets migration requires the camp year event lookup");
  });
});

describe("changedYears (playa-0i3qp.11.5.13)", () => {
  const now: Record<number, CampYearEventResolution> = {
    2070: { status: "mapped", event: { id: "event-new", name: "New", status: "draft" } },
    2071: { status: "mapped", event: { id: "event-same", name: "Same", status: "draft" } },
    2072: { status: "missing" },
    2073: { status: "blocked", reason: "camp_year_event_mapping_unresolved" },
  };
  const resolve = vi.fn(async (year: number) => now[year] ?? { status: "missing" as const });

  it("names a year read as unmapped that is now mapped, and one whose mapping became blocked", async () => {
    resolve.mockClear();
    const years = await changedYears(
      [
        { year: 2073, eventId: "event-old" },
        { year: 2070, eventId: null },
        null,
        { year: 2071, eventId: "event-same" },
        { year: 2072, eventId: null },
        { year: 2070, eventId: null },
      ],
      resolve,
    );

    expect(years).toEqual([2070, 2073]);
    // Each year is re-read once.
    expect(resolve.mock.calls.map(([year]) => year)).toEqual([2073, 2070, 2071, 2072]);
  });

  it("names a year whose mapping now points at another event", async () => {
    await expect(changedYears([{ year: 2071, eventId: "event-old" }], resolve)).resolves.toEqual([2071]);
  });
});

describe("withoutEventOrYear (Copilot 4555108452)", () => {
  it("keeps rows with an event or a year and names the rows with neither", () => {
    const rows = [
      { row: { id: "a", event_id: "e1", year: null } },
      { row: { id: "b", year: 2072 } },
      { row: { id: "c" } },
    ];

    const { kept, line } = withoutEventOrYear("fee_assignments", rows);

    expect(kept.map((entry) => entry.row.id)).toEqual(["a", "b"]);
    expect(line).toBe(
      "1 fee_assignments row(s) were not imported: they have neither an event nor a year, and fee_assignments requires one. Give their source rows a year, or their camp year an event, then re-run fee_assignments.",
    );
  });

  it("passes every row of a table without the check", () => {
    const { kept, line } = withoutEventOrYear("profiles", [{ row: { id: "c" } }]);

    expect(kept).toHaveLength(1);
    expect(line).toBeNull();
  });

  // 22 (#2512): 20261102140000 dropped dues_payments_event_or_legacy_year_check, so a dues line with
  // neither an event nor a year is valid and must be written.
  it("keeps a dues line with neither an event nor a year", () => {
    const { kept, line } = withoutEventOrYear("dues_payments", [{ row: { id: "d" } }]);

    expect(kept).toHaveLength(1);
    expect(line).toBeNull();
  });

  // The guard's table list is the schema's CHECKs, never a hand list that drifts from the migrations.
  it("guards exactly the importer targets whose schema has an event-or-year CHECK", () => {
    const checked = Object.entries(TARGET_TABLE_OBJECTS)
      .filter(([, table]) =>
        getTableConfig(table).checks.some((c) => /_(event_or_legacy_year_check|legacy_year_required)$/.test(c.name)),
      )
      .map(([name]) => name)
      .sort();

    expect([...EVENT_OR_YEAR_TABLES].sort()).toEqual(checked);
    expect(checked).not.toContain("dues_payments");
  });

  // The participation rule drops an annual row with no year only because the CHECK would refuse it.
  it("drops annual rows with no year only on tables with the CHECK", () => {
    const annual = Object.entries(YEAR_EVENT_MEMBER_RULES)
      .filter(([, rule]) => rule?.missing === "annual")
      .map(([name]) => name);

    for (const name of annual) expect(EVENT_OR_YEAR_TABLES.has(name as never), name).toBe(true);
  });
});

describe("windowEventOf (Copilot 4554828623)", () => {
  const rental = (row: TargetRow) => windowEventOf("bike_rentals", row);

  it("names the event of an active rental with a bike, the status default included", () => {
    expect(rental({ event_id: "e1", bike_id: "b1", status: "checked_out" })).toBe("e1");
    expect(rental({ event_id: "e1", bike_id: "b1" })).toBe("e1");
  });

  it("needs no window for a rental with no bike, no event, or a finished status, or another table", () => {
    expect(rental({ event_id: "e1", status: "reserved" })).toBeNull();
    expect(rental({ event_id: null, bike_id: "b1" })).toBeNull();
    expect(rental({ event_id: "e1", bike_id: "b1", status: "returned" })).toBeNull();
    expect(windowEventOf("shelters", { event_id: "e1", bike_id: "b1" })).toBeNull();
  });
});
