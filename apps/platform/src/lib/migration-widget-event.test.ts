import { describe, expect, it, vi } from "vitest";

import type { MappingPlan } from "./migration-mapping-types";
import { type RunnerPorts, runMigration, type SourceRow, type TargetRow } from "./migration-runner";
import type { WidgetYearEventResolution } from "./migration-widget-event";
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
  resolve: (year: number) => WidgetYearEventResolution,
  existing: TargetRow[] = [],
  /** Events archived between the year lookup and the insert transaction. */
  archivedAtWrite: string[] = [],
) {
  const target = [...existing];
  const resolveYearEvent = vi.fn(async (year: number) => resolve(year));
  const recorded = new Map<string, string>();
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
  const writeRows = vi.fn(async (_table: string, rows: TargetRow[]) => insert(rows));
  const ports: RunnerPorts = {
    readSource: async () => sources,
    writeRows,
    writeWidgetRows: async (rows) => {
      const archivedEventIds = [
        ...new Set(rows.map((r) => String(r.event_id)).filter((id) => archivedAtWrite.includes(id))),
      ];
      const insertedIds = insert(rows.filter((r) => !archivedEventIds.includes(String(r.event_id))));
      return { insertedIds, archivedEventIds };
    },
    recordMappings: async (_t, entries) => {
      for (const e of entries) recorded.set(e.sourceUuid, e.targetId);
    },
    loadLookup: async () => recorded,
    provisionAuthUsers: async () => new Map(),
    resolveYearEvent,
  };
  return { ports, target, resolveYearEvent, writeRows };
}

const matched = (event = EVENT): WidgetYearEventResolution => ({ status: "matched", event });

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

  it("refuses a year with several events and still imports the other years", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2025), widget("w2", 2026)], (year) =>
      year === 2025 ? { status: "ambiguous", candidates: [{ name: "Spring" }, { name: "Main Burn" }] } : matched(),
    );

    const table = await run(ports);

    expect(target.map((r) => r.year)).toEqual([2026]);
    expect(table.warnings).toEqual([
      expect.stringMatching(
        /^Givebutter widgets for 2025 were not imported: 2025 has several events \(Spring, Main Burn\)/,
      ),
    ]);
  });

  it("refuses a year whose one event is archived", async () => {
    const { ports, target } = fakeTarget([widget("w1", 2023)], () =>
      matched({ id: "event-2023", name: "Old Burn", status: "archived" }),
    );

    const table = await run(ports);

    expect(target).toEqual([]);
    expect(table.warnings).toEqual([
      "Givebutter widgets for 2023 were not imported: its event Old Burn is archived and read-only.",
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
      "Givebutter widgets for 2026 were not imported: its event Main Burn is archived and read-only.",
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
    expect(result.tables[0]?.error).toBe("Givebutter widgets cannot be written by a fan-out");
    expect(writeRows).not.toHaveBeenCalled();
  });

  it.each([
    ["copies", { kind: "copy", sourceColumn: "event_id", targetColumn: "event_id" }],
    ["drops", { kind: "drop", sourceColumn: "event_id" }],
    ["sets", { kind: "constant", targetColumn: "event_id", value: "event-elsewhere" }],
    ["copies into the eventId alias of", { kind: "copy", sourceColumn: "tier_key", targetColumn: "eventId" }],
    ["sets the eventId alias of", { kind: "constant", targetColumn: "eventId", value: "event-elsewhere" }],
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

  it("fails the table when the port has no year event lookup", async () => {
    const { ports } = fakeTarget([widget("w1", 2026)], () => matched());

    const table = await run({ ...ports, resolveYearEvent: undefined });

    expect(table.status).toBe("error");
    expect(table.error).toBe("Givebutter widget migration requires the year event lookup");
  });
});
