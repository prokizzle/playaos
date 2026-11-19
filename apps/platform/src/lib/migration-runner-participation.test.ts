/**
 * How the runner checks a member-keyed row's event against the member's participation
 * (playa-0i3qp.11.5.13, PR 2): group B rows are refused where the event requires the participation,
 * imported annual for fee assignments and scholarships, and kept with a warning for payer requests;
 * group C children are written with `event_id` NULL for their trigger, minus the rows whose member
 * does not take part in the parent's event.
 */
import { describe, expect, it } from "vitest";

import { type IdMapWrite, insertedEntries } from "./migration-id-map-write";
import type { MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import { remapOwnedPlan, withIdentityParents } from "./migration-owned-fixtures.test-helpers";
import { inheritedEvents } from "./migration-participation";
import {
  NOT_ATTEMPTED_DISPOSITION,
  type NotAttemptedReason,
  type RunnerPorts,
  runMigration as runUnwrapped,
  type SourceRow,
  type TargetRow,
} from "./migration-runner";

/** {@link runUnwrapped} with the plan's owned copies remapped and identity parents (#2512). */
const runMigration: typeof runUnwrapped = (p, orgId, ports, options) => {
  const remapped = remapOwnedPlan(p);
  return runUnwrapped(remapped, orgId, withIdentityParents(remapped, ports), options);
};

const table = (name: string, copied: string[], withYear = true): TableMapping => ({
  sourceTable: name,
  targetTable: name as TableMapping["targetTable"],
  enabled: true,
  idStrategy: { kind: "auto" },
  columns: [
    { kind: "org_id", targetColumn: "org_id" },
    ...(withYear ? [{ kind: "copy" as const, sourceColumn: "year", targetColumn: "year" }] : []),
    ...copied.map((column) => ({ kind: "copy" as const, sourceColumn: column, targetColumn: column })),
  ],
  fkRemaps: [],
});

const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

// "event-2072" is the 2072 camp year's event; m1 takes part in it, m2 does not.
const PARTICIPATIONS = new Set(["event-2072:m1", "event-tier:m1"]);

function fakePorts(sources: Record<string, SourceRow[]>, parentEvents = new Map<string, string | null>()) {
  const written: Record<string, TargetRow[]> = {};
  const unchecked: string[] = [];
  const write = (name: string, rows: TargetRow[]) => {
    written[name] = [...(written[name] ?? []), ...rows];
    return rows.map((r) => String(r.id));
  };
  const ports: RunnerPorts = {
    readSource: async (name) => sources[name] ?? [],
    writeRows: async (name, rows) => {
      unchecked.push(name);
      return write(name, rows);
    },
    loadLookup: async () => new Map(),
    provisionAuthUsers: async () => new Map(),
    resolveYearEvent: async (year) =>
      year === 2072
        ? { status: "mapped", event: { id: "event-2072", name: "Burn 2072", status: "draft" } }
        : { status: "missing" },
    // tier-a has its own event; tier-2072 is a tier of the 2072 camp year's event.
    loadFeeTierEvents: async (ids) =>
      new Map(
        ids.flatMap((id): [string, string][] =>
          id === "tier-a" ? [[id, "event-tier"]] : id === "tier-2072" ? [[id, "event-2072"]] : [],
        ),
      ),
    loadParticipations: async (eventIds, profileIds) =>
      new Set(
        [...PARTICIPATIONS].filter((key) => {
          const [eventId, profileId] = key.split(":");
          return eventIds.includes(eventId ?? "") && profileIds.includes(profileId ?? "");
        }),
      ),
    loadParentEvents: async (_table, ids) => new Map([...parentEvents].filter(([id]) => ids.includes(id))),
    writeYearEventRows: async (name, rows) => ({
      insertedIds: write(name, rows),
      archivedEventIds: [],
      changedYears: [],
    }),
  };
  return { ports, written, unchecked };
}

const resultOf = (result: Awaited<ReturnType<typeof runMigration>>, name: string) =>
  result.tables.find((t) => t.targetTable === name);

/**
 * Every row read is inserted, a conflict, or skipped; every skipped row has a reason code; and a row
 * skipped for a retryable code leaves its table `incomplete` under that code (`NOT_ATTEMPTED_DISPOSITION`).
 */
const expectEveryRowCoded = (result: Awaited<ReturnType<typeof runMigration>>) => {
  for (const t of result.tables) {
    expect(t.read, `${t.targetTable} read`).toBe(t.inserted + (t.conflicts ?? 0) + t.skipped);
    const coded = Object.values(t.notAttempted ?? {}).reduce((sum, n) => sum + (n ?? 0), 0);
    expect(coded, `${t.targetTable} skipped rows coded`).toBe(t.skipped);
    expect(t.notAttempted?.unclassified, `${t.targetTable} unclassified`).toBeUndefined();
    const retryable = (Object.keys(t.notAttempted ?? {}) as NotAttemptedReason[]).filter(
      (reason) => NOT_ATTEMPTED_DISPOSITION[reason] === "retryable",
    );
    if (t.status === "error") continue;
    // A table whose only unwritten rows are final (Copilot, #2512) ends `done`: nothing a re-run writes.
    if (retryable.length === 0) {
      if ((t.unfinished ?? []).length === 0) expect(t.status, `${t.targetTable} with only final rows`).toBe("done");
      continue;
    }
    expect(t.status, `${t.targetTable} status with ${retryable.join(", ")}`).toBe("incomplete");
    expect(t.incompleteReasons, `${t.targetTable} incomplete reasons`).toEqual(expect.arrayContaining(retryable));
  }
};

describe("runMigration member participation", () => {
  it.each([
    ["bike_rentals", "member_id"],
    ["sap_assignments", "user_id"],
    ["shelters", "owner_user_id"],
  ])("refuses a %s row whose member has no participation in its year's event", async (name, column) => {
    const { ports, written } = fakePorts({
      [name]: [
        { id: "r1", year: 2072, [column]: "m1" },
        { id: "r2", year: 2072, [column]: "m2" },
        { id: "r3", year: 2071, [column]: "m2" },
      ],
    });
    const result = await runMigration(plan([table(name, [column])]), "org-1", ports);

    expect(written[name]?.map((r) => [r.id, r.event_id])).toEqual([
      [expect.any(String), "event-2072"],
      [expect.any(String), null],
    ]);
    expect(written[name]?.map((r) => r[column])).toEqual(["m1", "m2"]);
    expect(resultOf(result, name)).toMatchObject({
      skipped: 1,
      warnings: [
        `1 ${name} row(s) for members with no participation in Burn 2072 were not imported: the event requires the member's participation.`,
      ],
    });
  });

  it.each(["fee_assignments", "scholarships"])(
    "imports a %s row annual, year kept, when its member has no participation in the year's event",
    async (name) => {
      const { ports, written } = fakePorts({
        [name]: [
          { id: "r1", year: 2072, user_id: "m1" },
          { id: "r2", year: 2072, user_id: "m2" },
        ],
      });
      const result = await runMigration(plan([table(name, ["user_id"])]), "org-1", ports);

      expect(written[name]?.map((r) => [r.user_id, r.year, r.event_id])).toEqual([
        ["m1", 2072, "event-2072"],
        ["m2", 2072, null],
      ]);
      expect(resultOf(result, name)).toMatchObject({
        skipped: 0,
        warnings: [
          `1 ${name} row(s) for members with no participation in Burn 2072 were imported annual: they will not appear in Burn 2072's finance views until the member has a participation and the row is re-attributed.`,
        ],
      });
    },
  );

  it("keeps a tiered fee assignment's tier when the participation check makes it annual", async () => {
    // fee_assignments_org_event_fee_tier_fkey pairs (org, event, tier): with event_id NULL the
    // composite key is not checked, so the tier stays on the annual row.
    const { ports, written } = fakePorts({
      fee_assignments: [
        { id: "r1", year: 2072, user_id: "m1", fee_tier_id: "tier-a" },
        { id: "r2", year: 2072, user_id: "m2", fee_tier_id: "tier-a" },
      ],
    });
    const result = await runMigration(plan([table("fee_assignments", ["user_id", "fee_tier_id"])]), "org-1", ports);

    expect(written.fee_assignments?.map((r) => [r.user_id, r.fee_tier_id, r.event_id])).toEqual([
      ["m1", "tier-a", "event-tier"],
      ["m2", "tier-a", null],
    ]);
    expect(resultOf(result, "fee_assignments")?.warnings).toEqual([
      "1 fee_assignments row(s) for members with no participation in their event were imported annual: they will not appear in their event's finance views until the member has a participation and the row is re-attributed.",
    ]);
  });

  // Copilot 4555108452: annual needs a year. A tier-attributed row with none would violate
  // fee_assignments_event_or_legacy_year_check and roll back the whole table, so it is not sent.
  it.each([
    ["fee_assignments", "fee_tier_id", "tier-2072"],
    ["scholarships", "year", null],
  ])("leaves a %s row with no year and a non-participating member not attempted", async (name, column, value) => {
    const rows =
      name === "fee_assignments"
        ? [
            { id: "r1", year: null, user_id: "m1", fee_tier_id: value },
            { id: "r2", year: null, user_id: "m2", fee_tier_id: value },
          ]
        : [
            { id: "r1", year: null, user_id: "m1" },
            { id: "r2", year: null, user_id: "m2" },
          ];
    const { ports, written } = fakePorts({ [name]: rows });

    const result = await runMigration(
      plan([table(name, ["user_id", ...(column === "year" ? [] : [column])])]),
      "org-1",
      ports,
    );

    const t = resultOf(result, name);
    expect(t?.read).toBe((t?.inserted ?? 0) + (t?.conflicts ?? 0) + (t?.skipped ?? 0));
    if (name === "scholarships") {
      // No year and no tier: neither row has an event, so neither may be sent.
      expect(written[name]).toBeUndefined();
      expect(t).toMatchObject({ status: "incomplete", skipped: 2, notAttempted: { no_annual_year: 2 } });
      return;
    }
    expect(written[name]?.map((r) => [r.user_id, r.event_id])).toEqual([["m1", "event-2072"]]);
    expect(t).toMatchObject({
      status: "incomplete",
      inserted: 1,
      skipped: 1,
      conflicts: 0,
      notAttempted: { no_annual_year: 1 },
      incompleteReasons: ["no_annual_year"],
      unfinished: [
        "1 fee_assignments row(s) were not imported: their member has no participation in their event, and with no year they cannot be kept annual. Add the member's participation in their event (their camp year row), then re-run fee_assignments.",
      ],
    });
  });

  it("keeps a shelter payer request's event with a warning when a member has no participation", async () => {
    const { ports, written } = fakePorts({
      shelter_payer_requests: [
        { id: "r1", year: 2072, requester_id: "m1", payer_id: "m1" },
        { id: "r2", year: 2072, requester_id: "m1", payer_id: "m2" },
      ],
    });
    const result = await runMigration(
      plan([table("shelter_payer_requests", ["requester_id", "payer_id"])]),
      "org-1",
      ports,
    );

    expect(written.shelter_payer_requests?.map((r) => r.event_id)).toEqual(["event-2072", "event-2072"]);
    expect(resultOf(result, "shelter_payer_requests")?.warnings).toEqual([
      "1 shelter_payer_requests row(s) for members with no participation in Burn 2072.",
    ]);
  });

  it("writes a child with event_id NULL through the event-checked writer, minus rows outside the parent's event", async () => {
    const { ports, written, unchecked } = fakePorts(
      {
        shift_signups: [
          { id: "r1", shift_id: "shift-1", user_id: "m1", event_id: "source-event" },
          { id: "r2", shift_id: "shift-1", user_id: "m2" },
          { id: "r3", shift_id: "shift-annual", user_id: "m2" },
        ],
      },
      new Map([
        ["shift-1", "event-2072"],
        ["shift-annual", null],
      ]),
    );
    const result = await runMigration(plan([table("shift_signups", ["shift_id", "user_id"], false)]), "org-1", ports);

    expect(written.shift_signups?.map((r) => [r.user_id, r.shift_id, r.event_id])).toEqual([
      ["m1", "shift-1", null],
      ["m2", "shift-annual", null],
    ]);
    expect(unchecked).not.toContain("shift_signups");
    expect(resultOf(result, "shift_signups")).toMatchObject({
      skipped: 1,
      warnings: [
        "1 shift_signups row(s) were not imported: their member has no participation in the event of their shift.",
      ],
    });
  });

  it("refuses a plan that maps a child table's event_id", async () => {
    const { ports, written } = fakePorts({ meeting_rsvps: [{ id: "r1", meeting_id: "x", event_id: "e" }] });
    const result = await runMigration(
      plan([table("meeting_rsvps", ["meeting_id", "event_id"], false)]),
      "org-1",
      ports,
    );

    expect(written.meeting_rsvps).toBeUndefined();
    expect(resultOf(result, "meeting_rsvps")?.status).toBe("error");
  });

  it("attributes a fee assignment fan-out by its year, then the member's participation", async () => {
    const { ports, written, unchecked } = fakePorts({
      profiles: [
        { id: "src-1", auth_user_id: "m1", email: "a@x", fee_tier_id: "tier-x", year_joined: 2072 },
        { id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-x", year_joined: 2072 },
        { id: "src-3", auth_user_id: "m3", email: "c@x", fee_tier_id: "tier-x", year_joined: 2071 },
      ],
    });
    const profiles: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
      ],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "fee_assignments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const result = await runMigration(plan([profiles]), "org-1", ports);

    expect(unchecked).not.toContain("fee_assignments");
    expect(written.fee_assignments?.map((r) => [r.user_id, r.year, r.event_id])).toEqual([
      ["m1", 2072, "event-2072"],
      ["m2", 2072, null],
      ["m3", 2071, null],
    ]);
    expect(resultOf(result, "profiles")?.warnings).toContain(
      "1 fee_assignments row(s) for members with no participation in Burn 2072 were imported annual: they will not appear in Burn 2072's finance views until the member has a participation and the row is re-attributed.",
    );
  });

  // Copilot 4559528366: the annual fallback cleared event_id, and with it the tier's event from the
  // write's guard set, so an assignment on an archived event's tier was written into the open year.
  describe("a non-participating member on a tier of an archived event", () => {
    /** The real writer's contract: a row any of whose guard events is archived is withheld. */
    const archivedTierPorts = (sources: Record<string, SourceRow[]>) => {
      const base = fakePorts(sources);
      const guardsSeen: (string | null)[][] = [];
      const ports: RunnerPorts = {
        ...base.ports,
        writeYearEventRows: async (name, rows, _idMap, guards) => {
          const rowGuards = rows.map((row, i) => [...(guards?.[i] ?? [row.event_id as string | null])]);
          guardsSeen.push(...rowGuards);
          const open = rows.filter((_row, i) => !(rowGuards[i] ?? []).includes("event-tier"));
          base.written[name] = [...(base.written[name] ?? []), ...open];
          return {
            insertedIds: open.map((row) => String(row.id)),
            archivedEventIds: rowGuards.some((ids) => ids.includes("event-tier")) ? ["event-tier"] : [],
            changedYears: [],
          };
        },
      };
      return { ports, written: base.written, guardsSeen };
    };

    it("withholds the main row as event_archived, not annual into the open year", async () => {
      const { ports, written, guardsSeen } = archivedTierPorts({
        fee_assignments: [{ id: "r2", year: 2072, user_id: "m2", fee_tier_id: "tier-a" }],
      });
      const result = await runMigration(plan([table("fee_assignments", ["user_id", "fee_tier_id"])]), "org-1", ports);

      expect(guardsSeen).toEqual([[null, "event-2072", "event-tier"]]);
      expect(written.fee_assignments ?? []).toEqual([]);
      expect(resultOf(result, "fee_assignments")).toMatchObject({
        status: "incomplete",
        inserted: 0,
        skipped: 1,
        notAttempted: { event_archived: 1 },
      });
      expectEveryRowCoded(result);
    });

    it("withholds the fan-out row as event_archived too", async () => {
      const { ports, written, guardsSeen } = archivedTierPorts({
        profiles: [{ id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-a", year_joined: 2072 }],
      });
      const profiles: TableMapping = {
        sourceTable: "profiles",
        targetTable: "profiles",
        enabled: true,
        idStrategy: { kind: "source_column", column: "auth_user_id" },
        columns: [
          { kind: "org_id", targetColumn: "org_id" },
          { kind: "copy", sourceColumn: "email", targetColumn: "email" },
        ],
        fkRemaps: [],
        fanouts: [
          {
            sourceColumn: "fee_tier_id",
            targetTable: "fee_assignments",
            whenNull: "skip",
            parentUserIdColumn: "user_id",
            yearColumn: "year",
            yearFrom: "year_joined_or_created_at",
            columns: [
              { kind: "org_id", targetColumn: "org_id" },
              { kind: "copy", sourceColumn: "fee_tier_id", targetColumn: "fee_tier_id" },
            ],
          },
        ],
      };
      // Since the owned-reference rule (#2512), a fan-out cannot remap, so one that copies a raw fee tier
      // id is refused at preflight, before anything is written. The fan-out tier guard below the plan
      // is unreachable through a plan until fan-outs can remap a reference (playa-0i3qp.11.146).
      await expect(runUnwrapped(plan([profiles]), "org-1", ports)).rejects.toMatchObject({
        reason: "reference_unowned",
      });
      expect(guardsSeen).toEqual([]);
      expect(written).toEqual({});
    });
  });

  describe("a profile fan-out that needs this run's participations (Copilot 4553531372)", () => {
    const feeFanoutProfiles: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
      ],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "fee_assignments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const campYears = table("member_camp_years", ["user_id"]);
    const sources = {
      profiles: [{ id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-x", year_joined: 2072 }],
      member_camp_years: [{ id: "cy-2", year: 2072, user_id: "m2" }],
    };

    it("waits for camp years in the default table order, then reads the participation they wrote", async () => {
      const { ports, written } = fakePorts(sources);
      const order: string[] = [];
      const participations = new Set<string>();
      const writeEvent = ports.writeYearEventRows;
      ports.writeYearEventRows = async (name, rows, ...rest) => {
        order.push(name);
        return writeEvent
          ? writeEvent(name, rows, ...rest)
          : { insertedIds: [], archivedEventIds: [], changedYears: [] };
      };
      ports.writeRows = async (name, rows) => {
        order.push(name);
        return rows.map((r) => String(r.id));
      };
      ports.writeCampYearRows = async (entries) => {
        order.push("member_camp_years");
        for (const { row } of entries) participations.add(`event-2072:${String(row.user_id)}`);
        return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
      };
      ports.loadParticipations = async (eventIds, profileIds) =>
        new Set(
          [...participations].filter((key) => {
            const [eventId, profileId] = key.split(":");
            return eventIds.includes(eventId ?? "") && profileIds.includes(profileId ?? "");
          }),
        );

      // Listed out of order: the runner sorts the tables, profiles first.
      const result = await runMigration(plan([campYears, feeFanoutProfiles]), "org-1", ports);

      expect(order).toEqual(["profiles", "member_camp_years", "fee_assignments"]);
      expect(written.fee_assignments?.map((r) => [r.user_id, r.year, r.event_id])).toEqual([
        ["m2", 2072, "event-2072"],
      ]);
      expect(resultOf(result, "profiles")?.warnings ?? []).toEqual([]);
    });

    it("writes and maps nothing for the fan-out when camp years fail, so a re-run imports it", async () => {
      const { ports, written } = fakePorts(sources);
      const mapped: string[] = [];
      ports.writeYearEventRows = async (_name, rows, idMap) => {
        mapped.push(idMap.mapKey);
        return { insertedIds: rows.map((r) => String(r.id)), archivedEventIds: [], changedYears: [] };
      };
      ports.writeCampYearRows = async () => {
        throw new Error("camp years unavailable");
      };

      const result = await runMigration(plan([feeFanoutProfiles, campYears]), "org-1", ports);

      expect(written.fee_assignments).toBeUndefined();
      expect(mapped).toEqual([]);
      expect(resultOf(result, "member_camp_years")?.status).toBe("error");
      expect(resultOf(result, "profiles")).toMatchObject({
        status: "incomplete",
        unfinished: [
          "1 fee_assignments row(s) of profiles were not imported: they need this run's camp year participations, which did not import (camp years failed: camp years unavailable). Nothing was recorded for them; re-run profiles after camp years.",
        ],
      });
      expect(resultOf(result, "profiles")?.warnings).toBeUndefined();
    });

    it("holds back the rows of a year camp years held for pending applications, unwritten and unmapped", async () => {
      // Applications disabled with an unmapped 2072 row: camp years hold 2072, so m2's participation
      // for it is still to come from this import.
      const applications = { ...table("applications", []), enabled: false };
      const { ports } = fakePorts({ ...sources, applications: [{ id: "a1", year: 2072 }] });
      const mapped: string[] = [];
      ports.writeYearEventRows = async (_name, rows, idMap) => {
        mapped.push(idMap.mapKey);
        return { insertedIds: rows.map((r) => String(r.id)), archivedEventIds: [], changedYears: [] };
      };
      const campYearEntries: string[] = [];
      ports.writeCampYearRows = async (entries) => {
        campYearEntries.push(...entries.map((e) => e.sourceUuid));
        return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
      };

      const result = await runMigration(plan([feeFanoutProfiles, campYears, applications]), "org-1", ports);

      expect(campYearEntries).toEqual([]);
      expect(mapped.filter((key) => key === "fanout:fee_assignments")).toEqual([]);
      expect(resultOf(result, "profiles")).toMatchObject({
        status: "incomplete",
        unfinished: [
          expect.stringContaining(
            "1 fee_assignments row(s) of profiles for 2072 were not imported: their camp year 2072 participations are still to come",
          ),
        ],
      });
    });

    it.each(["fee_assignments", "scholarships"])(
      "holds a main %s row of a year waiting for applications, never writing it annual",
      async (name) => {
        const applications = { ...table("applications", []), enabled: false };
        const { ports, written } = fakePorts({
          member_camp_years: sources.member_camp_years,
          applications: [{ id: "a1", year: 2072 }],
          [name]: [
            { id: "r1", year: 2072, user_id: "m2" },
            { id: "r2", year: 2071, user_id: "m2" },
          ],
        });
        ports.writeCampYearRows = async (entries) => ({
          insertedIds: entries.map((e) => e.sourceUuid),
          refused: 0,
          closed: 0,
          warnings: [],
        });

        const result = await runMigration(plan([campYears, applications, table(name, ["user_id"])]), "org-1", ports);

        // Only the 2071 row (no event, so no participation is expected) is written.
        expect(written[name]?.map((r) => [r.year, r.event_id])).toEqual([[2071, null]]);
        expect(resultOf(result, name)).toMatchObject({
          skipped: 1,
          status: "incomplete",
          unfinished: [
            expect.stringContaining(
              `1 ${name} row(s) for 2072 were not imported: their camp year 2072 participations are still to come`,
            ),
          ],
        });
        expect(resultOf(result, name)?.unfinished?.[0]).toContain(`re-run ${name} after camp years import 2072.`);
      },
    );

    // An event-less row is written only once camp years have finished its year: when they fail, the
    // step that would give the year an event or its participations did not run (#2512 ruling).
    describe("a row that looks annual", () => {
      const annualRow = { fee_assignments: [{ id: "f1", year: 2071, user_id: "m2" }] };

      it("is held when camp years failed", async () => {
        const { ports, written } = fakePorts({ ...sources, ...annualRow });
        ports.writeCampYearRows = async () => {
          throw new Error("camp years unavailable");
        };

        const result = await runMigration(plan([campYears, table("fee_assignments", ["user_id"])]), "org-1", ports);

        expect(written.fee_assignments).toBeUndefined();
        expect(resultOf(result, "fee_assignments")).toMatchObject({
          status: "incomplete",
          incompleteReasons: ["camp_years_failed"],
        });
      });

      it("is written annual once camp years completed and its year has no event", async () => {
        const { ports, written } = fakePorts({ ...sources, ...annualRow });
        ports.writeCampYearRows = async (entries) => ({
          insertedIds: entries.map((e) => e.sourceUuid),
          refused: 0,
          closed: 0,
          warnings: [],
        });

        const result = await runMigration(plan([campYears, table("fee_assignments", ["user_id"])]), "org-1", ports);

        expect(written.fee_assignments?.map((r) => [r.year, r.event_id])).toEqual([[2071, null]]);
        expect(resultOf(result, "fee_assignments")?.status).toBe("done");
      });
    });

    // One hold for every shape (Copilot 4554531088, 4554531137, 4554531181): a participation-dependent
    // row whose participations are still to come is written nowhere and mapped nowhere, and the table
    // that would write it is left for "Re-run incomplete" (not `done`).
    describe("one hold for main rows and both fan-out paths", () => {
      const feeFanout = feeFanoutProfiles.fanouts ?? [];
      // A producer after camp years, so its fan-out runs with it instead of waiting.
      const lateProducer: TableMapping = { ...table("member_tags", ["auth_user_id"]), fanouts: feeFanout };
      interface Shape {
        tables: TableMapping[];
        producer: string;
        /** The participation-dependent table whose rows must not be written. */
        held: string;
        extra: Record<string, SourceRow[]>;
        parents?: Map<string, string | null>;
      }
      // A child takes its parent's event; the parent is in Burn 2072 and m2 has no participation yet.
      const child = (name: string, parentColumn: string, parentId: string): Shape => ({
        tables: [table(name, [parentColumn, "user_id"], false)],
        producer: name,
        held: name,
        extra: { [name]: [{ id: `${name}-1`, [parentColumn]: parentId, user_id: "m2" }] },
        parents: new Map([[parentId, "event-2072"]]),
      });
      const shapes: Record<string, Shape> = {
        "main row": {
          tables: [table("fee_assignments", ["user_id"])],
          producer: "fee_assignments",
          held: "fee_assignments",
          extra: { fee_assignments: [{ id: "f1", year: 2072, user_id: "m2" }] },
        },
        // Stored under 2071, but its tier puts it in Burn 2072 (Copilot 4554828552).
        "tier-attributed main row": {
          tables: [table("fee_assignments", ["user_id", "fee_tier_id"])],
          producer: "fee_assignments",
          held: "fee_assignments",
          extra: { fee_assignments: [{ id: "f1", year: 2071, user_id: "m2", fee_tier_id: "tier-2072" }] },
        },
        "deferred fan-out": { tables: [feeFanoutProfiles], producer: "profiles", held: "fee_assignments", extra: {} },
        "non-deferred fan-out": {
          tables: [lateProducer],
          producer: "member_tags",
          held: "fee_assignments",
          extra: { member_tags: [{ id: "t1", auth_user_id: "m2", fee_tier_id: "tier-x", year_joined: 2072 }] },
        },
        // Children keyed by participation (Copilot 4554828495).
        "shift signup": child("shift_signups", "shift_id", "shift-1"),
        "meeting rsvp": child("meeting_rsvps", "meeting_id", "meeting-1"),
        "shelter assignment": child("shelter_assignments", "shelter_id", "shelter-1"),
      };
      // "camp-year row refused": camp years ran, but refused m2's row for a fixable reason (22, #2512).
      type Cause = "held year" | "camp-years failed" | "budget stop" | "camp-year row refused";
      const causes: Cause[] = ["held year", "camp-years failed", "budget stop", "camp-year row refused"];
      // A fan-out run with a producer after camp years carries the producer row's own id, not a member,
      // so no member's camp-year row applies to it: a member's fan-outs come from profiles, which always
      // run before camp years (the deferred path).
      const cases = Object.keys(shapes).flatMap((shape) =>
        causes
          .filter((cause) => !(shape === "non-deferred fan-out" && cause === "camp-year row refused"))
          .map((cause) => [shape, cause] as const),
      );

      it.each(cases)("%s × %s: nothing written, nothing mapped, producer retryable", async (shape, cause) => {
        const { tables, producer, held, extra, parents } = shapes[shape] as Shape;
        const applications = { ...table("applications", []), enabled: false };
        const { ports } = fakePorts(
          {
            ...sources,
            ...extra,
            ...(cause === "held year" ? { applications: [{ id: "a1", year: 2072 }] } : {}),
          },
          parents,
        );
        const heldWrites: string[] = [];
        const record = (name: string, mapKey: string, count: number) => {
          if (count > 0 && (name === held || mapKey.includes(held))) heldWrites.push(mapKey);
        };
        ports.writeYearEventRows = async (name, rows, idMap) => {
          record(name, idMap.mapKey, rows.length);
          return { insertedIds: rows.map((r) => String(r.id)), archivedEventIds: [], changedYears: [] };
        };
        ports.writeRows = async (name, rows, idMap) => {
          record(name, idMap.mapKey, rows.length);
          return rows.map((r) => String(r.id));
        };
        ports.writeCampYearRows = async (entries) => {
          if (cause === "camp-years failed") throw new Error("camp years unavailable");
          if (cause === "camp-year row refused")
            return { insertedIds: [], refused: entries.length, closed: 0, warnings: [] };
          return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
        };
        // The budget runs out once the producer's prerequisite has started: before camp years for the
        // deferred fan-out, after them for the others.
        const started: string[] = [];
        const stopAfter = shape === "deferred fan-out" ? "profiles" : "member_camp_years";
        const result = await runMigration(
          plan([...tables, campYears, ...(cause === "held year" ? [applications] : [])]),
          "org-1",
          ports,
          {
            onProgress: (event) => {
              if (event.type === "table_started") started.push(event.targetTable);
            },
            ...(cause === "budget stop" ? { outOfTime: () => started.includes(stopAfter) } : {}),
          },
        );

        expect(heldWrites).toEqual([]);
        // Every row read is inserted, a conflict, or skipped; the held ones are not attempted.
        expectEveryRowCoded(result);
        const producerResult = resultOf(result, producer);
        // The run ledger stores these codes (`incompleteTables`), never the lines.
        const reason = {
          "held year": "held_year",
          "camp-years failed": "camp_years_failed",
          "budget stop": "camp_years_not_run",
          "camp-year row refused": "held_year",
        }[cause];
        if (producerResult) {
          expect(producerResult.status).toBe("incomplete");
          expect(producerResult.unfinished?.length).toBeGreaterThan(0);
          expect(producerResult.incompleteReasons).toEqual([reason]);
          if (producer === held) expect(producerResult.notAttempted).toEqual({ [reason]: 1 });
        } else expect(result.remaining).toContain(producer);
      });

      // 22 (#2512): a refused camp-year row leaves its participation to come. The member's fee
      // assignment, main row and fan-out, waits for it instead of being written annual and mapped.
      it("holds a refused camp-year row's member, then writes both rows with the event once it is repaired", async () => {
        const run = async (repaired: boolean) => {
          const { ports, written } = fakePorts({
            ...sources,
            fee_assignments: [{ id: "f1", year: 2072, user_id: "m2" }],
          });
          const recorded = new Map<string, Map<string, string>>();
          ports.loadLookup = async (key) => new Map(recorded.get(key) ?? []);
          ports.writeCampYearRows = async (entries, mapKey) => {
            if (!repaired) return { insertedIds: [], refused: entries.length, closed: 0, warnings: [] };
            recorded.set(mapKey, new Map(entries.map((e) => [e.sourceUuid, e.sourceUuid])));
            return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
          };
          if (repaired) ports.loadParticipations = async () => new Set(["event-2072:m2"]);
          const result = await runMigration(
            plan([feeFanoutProfiles, campYears, table("fee_assignments", ["user_id"])]),
            "org-1",
            ports,
          );
          return { result, written };
        };

        const first = await run(false);
        expect(first.written.fee_assignments).toBeUndefined();
        expect(resultOf(first.result, "fee_assignments")).toMatchObject({
          status: "incomplete",
          notAttempted: { held_year: 1 },
        });
        expect(resultOf(first.result, "profiles")).toMatchObject({ status: "incomplete" });
        expectEveryRowCoded(first.result);

        const second = await run(true);
        expect(second.written.fee_assignments?.map((r) => [r.user_id, r.event_id])).toEqual([
          ["m2", "event-2072"],
          ["m2", "event-2072"],
        ]);
        expect(resultOf(second.result, "fee_assignments")?.status).toBe("done");
        expect(resultOf(second.result, "profiles")?.status).toBe("done");
      });

      // 22 (#2512): the hold must not depend on camp years being in this run.
      it("holds the member on a re-run without camp years, then writes the row with the event once repaired", async () => {
        const recorded = new Map<string, Map<string, string>>();
        const run = async (stage: "refused" | "fees_only" | "repaired") => {
          const { ports, written } = fakePorts({
            ...sources,
            fee_assignments: [{ id: "f1", year: 2072, user_id: "m2" }],
          });
          ports.loadLookup = async (key) => new Map(recorded.get(key) ?? []);
          ports.writeCampYearRows = async (entries, mapKey) => {
            if (stage !== "repaired") return { insertedIds: [], refused: entries.length, closed: 0, warnings: [] };
            recorded.set(mapKey, new Map(entries.map((e) => [e.sourceUuid, e.sourceUuid])));
            return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
          };
          if (stage === "repaired") ports.loadParticipations = async () => new Set(["event-2072:m2"]);
          const only = stage === "fees_only" ? new Set<TargetTableName>(["fee_assignments"]) : undefined;
          const result = await runMigration(plan([campYears, table("fee_assignments", ["user_id"])]), "org-1", ports, {
            only,
          });
          return { result, written };
        };

        const refused = await run("refused");
        expect(refused.written.fee_assignments).toBeUndefined();

        const feesOnly = await run("fees_only");
        expect(feesOnly.written.fee_assignments).toBeUndefined();
        expect(resultOf(feesOnly.result, "fee_assignments")).toMatchObject({
          status: "incomplete",
          notAttempted: { held_year: 1 },
        });
        expectEveryRowCoded(feesOnly.result);

        const repaired = await run("repaired");
        expect(repaired.written.fee_assignments?.map((r) => [r.user_id, r.event_id])).toEqual([["m2", "event-2072"]]);
        expect(resultOf(repaired.result, "fee_assignments")?.status).toBe("done");
      });

      it("holds every participation-dependent row when the camp year source cannot be read", async () => {
        const { ports, written } = fakePorts({
          ...sources,
          fee_assignments: [{ id: "f1", year: 2072, user_id: "m1" }],
        });
        const read = ports.readSource;
        ports.readSource = async (name) => {
          if (name === "member_camp_years") throw new Error("source offline");
          return read(name);
        };

        const result = await runMigration(plan([campYears, table("fee_assignments", ["user_id"])]), "org-1", ports, {
          only: new Set<TargetTableName>(["fee_assignments"]),
        });

        expect(written.fee_assignments).toBeUndefined();
        expect(resultOf(result, "fee_assignments")).toMatchObject({
          status: "incomplete",
          notAttempted: { camp_years_failed: 1 },
        });
      });

      // 22 (#2512): a fan-out row its open year refused (a blocked camp-year mapping) is retryable.
      it("leaves the producer incomplete when its fan-out row's open year is refused", async () => {
        const { ports, written } = fakePorts({
          profiles: [{ id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-x", year_joined: 2073 }],
        });
        ports.resolveYearEvent = async () => ({ status: "blocked", reason: "its mapping names no event" });

        const result = await runMigration(plan([feeFanoutProfiles]), "org-1", ports);

        expect(written.fee_assignments).toBeUndefined();
        expect(resultOf(result, "profiles")).toMatchObject({
          status: "incomplete",
          incompleteReasons: ["year_refused"],
        });
      });

      it("keeps a fully written producer's informational warnings `done`", async () => {
        const { ports } = fakePorts({ ...sources, fee_assignments: [{ id: "f1", year: 2072, user_id: "m2" }] });
        ports.writeCampYearRows = async (entries) => ({
          insertedIds: entries.map((e) => e.sourceUuid),
          refused: 0,
          closed: 0,
          warnings: [],
        });

        const result = await runMigration(plan([campYears, table("fee_assignments", ["user_id"])]), "org-1", ports);

        // m2 has no participation in Burn 2072 here, so the row is written annual with a warning.
        expect(resultOf(result, "fee_assignments")).toMatchObject({ status: "done", warnings: [expect.any(String)] });
        expect(resultOf(result, "fee_assignments")?.unfinished).toBeUndefined();
      });
    });

    // 22 (#2512): a WAFW plan without camp years still holds on the source's unimported camp-year
    // rows, through the default camp-year mapping (its member remap reads the source member id).
    it("holds the fan-out on the default camp-year mapping when the plan has none", async () => {
      const campYearRow = { id: "cy-2", year: 2072, user_id: "src-2" };
      const run = async (imported: boolean) => {
        const { ports, written } = fakePorts({ ...sources, member_camp_years: [campYearRow] });
        ports.loadLookup = async (key) => new Map(key === "member_camp_years" && imported ? [["cy-2", "t-cy-2"]] : []);
        const result = await runMigration(plan([feeFanoutProfiles]), "org-1", ports);
        return { result, written };
      };

      const pending = await run(false);
      expect(pending.written.fee_assignments).toBeUndefined();
      expect(resultOf(pending.result, "profiles")).toMatchObject({ status: "incomplete" });

      const imported = await run(true);
      expect(imported.written.fee_assignments?.map((r) => r.user_id)).toEqual(["m2"]);
    });

    // Copilot overview on #2512: a fan-out row names only a parent that exists.
    it("writes fan-out rows only for parents inserted this run or recorded earlier", async () => {
      const { ports, written } = fakePorts({
        profiles: [
          { id: "src-1", auth_user_id: "m1", email: "a@x", fee_tier_id: "tier-x", year_joined: 2072 },
          { id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-x", year_joined: 2072 },
          { id: "src-3", auth_user_id: "m3", email: "c@x", fee_tier_id: "tier-x", year_joined: 2072 },
        ],
      });
      // src-3 imported on an earlier run; this run's insert of src-2 is conflict-ignored.
      ports.loadLookup = async (key) => new Map(key === "profiles" ? [["src-3", "m3"]] : []);
      const writeRows = ports.writeRows;
      ports.writeRows = async (name, rows, idMap) => {
        const ids = await writeRows(name, rows, idMap);
        return name === "profiles" ? ids.filter((id) => id !== "m2") : ids;
      };

      await runMigration(plan([feeFanoutProfiles]), "org-1", ports);

      expect(written.fee_assignments?.map((r) => r.user_id).sort()).toEqual(["m1", "m3"]);
    });

    it("runs the fan-out with its table when camp years are not in this run", async () => {
      const { ports, written } = fakePorts(sources);

      await runMigration(plan([feeFanoutProfiles]), "org-1", ports);

      expect(written.fee_assignments?.map((r) => r.user_id)).toEqual(["m2"]);
    });
  });

  // Copilot 4554828623: provisioning mints undated draft events, and the bike window guard would roll
  // back the whole insert. The writer leaves those rows instead, and the table is retryable.
  it("leaves the bike rentals of an undated event incomplete, naming the event, and writes the rest", async () => {
    const { ports, written } = fakePorts({
      bike_rentals: [
        { id: "r1", year: 2072, member_id: "m1", bike_id: "bike-1", status: "reserved" },
        { id: "r2", year: 2072, member_id: "m1", status: "reserved" },
      ],
    });
    ports.writeYearEventRows = async (name, rows) => {
      const writable = rows.filter((row) => row.bike_id == null);
      written[name] = writable;
      return {
        insertedIds: writable.map((r) => String(r.id)),
        archivedEventIds: [],
        changedYears: [],
        undatedEventIds: ["event-2072"],
      };
    };

    const result = await runMigration(
      plan([table("bike_rentals", ["member_id", "bike_id", "status"])]),
      "org-1",
      ports,
    );

    expect(written.bike_rentals?.map((r) => r.bike_id ?? null)).toEqual([null]);
    expect(resultOf(result, "bike_rentals")).toMatchObject({
      status: "incomplete",
      inserted: 1,
      read: 2,
      skipped: 1,
      conflicts: 0,
      notAttempted: { event_undated: 1 },
      incompleteReasons: ["event_undated"],
      unfinished: [
        "1 bike_rentals row(s) with an assigned bike were not imported: Burn 2072 has no dates or timezone, which a bike assignment needs. Set dates for Burn 2072, then re-run bike_rentals.",
      ],
    });
  });

  it("reports a child whose parent's event the writer found archived, and counts it unwritten", async () => {
    const { ports } = fakePorts(
      { meeting_rsvps: [{ id: "r1", meeting_id: "meeting-1", user_id: "m1" }] },
      new Map([["meeting-1", "event-2072"]]),
    );
    ports.writeYearEventRows = async () => ({
      insertedIds: [],
      archivedEventIds: ["event-2072"],
      changedYears: [],
      rowEvents: ["event-2072"],
    });

    const result = await runMigration(plan([table("meeting_rsvps", ["meeting_id", "user_id"], false)]), "org-1", ports);

    // The parent's event closes the year the child belongs to: final (22, #2512).
    expect(resultOf(result, "meeting_rsvps")).toMatchObject({
      inserted: 0,
      status: "done",
      notAttempted: { year_closed: 1 },
      warnings: ["1 meeting_rsvps row(s) were not imported: the event of their meeting is archived and read-only."],
    });
  });

  // Copilot (#2512, review 5883305270): a child refused before the writer for a missing participation
  // must not read as retryable when its parent's event is archived: no participation can arrive there.
  it("counts a child with no participation under an archived parent event as final, not retryable", async () => {
    const { ports } = fakePorts(
      {
        shift_signups: [
          { id: "r1", shift_id: "shift-old", user_id: "m2" },
          { id: "r2", shift_id: "shift-1", user_id: "m1" },
        ],
      },
      new Map([
        ["shift-old", "event-old"],
        ["shift-1", "event-2072"],
      ]),
    );
    ports.loadArchivedEvents = async (ids) => new Set(ids.filter((id) => id === "event-old"));

    const result = await runMigration(plan([table("shift_signups", ["shift_id", "user_id"], false)]), "org-1", ports);

    expect(resultOf(result, "shift_signups")).toMatchObject({
      inserted: 1,
      skipped: 1,
      status: "done",
      notAttempted: { year_closed: 1 },
      warnings: ["1 shift_signups row(s) were not imported: the event of their shift is archived and read-only."],
    });
    expectEveryRowCoded(result);
  });

  // 22 (#2512): a signature takes its event from its document, else its application, else its
  // participation. An event-less document under an archived owner event is final at prepare, signer
  // mismatch or not, and the rest is written.
  it("codes a signature under an archived application or participation event final at prepare", async () => {
    const { ports, written } = fakePorts(
      {
        document_signatures: [
          { id: "g1", document_id: "doc-annual", application_id: "app-old", user_id: "m1" },
          { id: "g2", document_id: "doc-annual", participation_id: "part-old", user_id: "m-other" },
          { id: "g3", document_id: "doc-annual", application_id: "app-live", user_id: "m1" },
        ],
      },
      new Map<string, string | null>([
        ["doc-annual", null],
        ["app-old", "event-old"],
        ["part-old", "event-old"],
        ["app-live", "event-2072"],
      ]),
    );
    ports.loadArchivedEvents = async (ids) => new Set(ids.filter((id) => id === "event-old"));
    const columns = ["document_id", "application_id", "participation_id", "user_id"];

    const result = await runMigration(plan([table("document_signatures", columns, false)]), "org-1", ports);

    expect(written.document_signatures?.map((r) => r.application_id)).toEqual(["app-live"]);
    expect(resultOf(result, "document_signatures")).toMatchObject({
      inserted: 1,
      skipped: 2,
      status: "done",
      notAttempted: { year_closed: 2 },
      warnings: [
        "2 document_signatures row(s) were not imported: the event of their document, application or participation is archived and read-only.",
      ],
    });
    expectEveryRowCoded(result);
  });

  // 22 (#2512): under lock, an archived event decides before a missing parent, member or signer.
  it("codes a child the writer found under an archived event year_closed before parent_missing", async () => {
    const { ports } = fakePorts({
      document_signatures: [
        { id: "g1", document_id: "doc-gone", application_id: "app-old" },
        { id: "g2", document_id: "doc-1" },
      ],
    });
    ports.writeYearEventRows = async () => ({
      insertedIds: ["t2"],
      archivedEventIds: ["event-old"],
      changedYears: [],
      rowEvents: ["event-old", null],
      inheritedChecks: [["event-old"], []],
      missingParents: ["document", null],
    });

    const result = await runMigration(
      plan([table("document_signatures", ["document_id", "application_id"], false)]),
      "org-1",
      ports,
    );

    expect(resultOf(result, "document_signatures")).toMatchObject({
      inserted: 1,
      skipped: 1,
      status: "done",
      notAttempted: { year_closed: 1 },
      warnings: [
        "1 document_signatures row(s) were not imported: the event of their document, application or participation is archived and read-only.",
      ],
    });
    expectEveryRowCoded(result);
  });

  it("decides a group C row on the first present event and checks every present one", () => {
    expect(inheritedEvents([null, "event-app", "event-part"])).toEqual({
      event: "event-app",
      checked: ["event-app", "event-part"],
    });
    expect(inheritedEvents(["event-doc", "event-doc", null])).toEqual({ event: "event-doc", checked: ["event-doc"] });
    expect(inheritedEvents([null, null, null])).toEqual({ event: null, checked: [] });
  });

  // 22 (#2512): a parent or member the writer did not find in the org is left out of the insert and
  // coded parent_missing, retryable (finalize counts the unmapped child as pending).
  it("codes the rows the writer found without their parent as parent_missing, retryable", async () => {
    const { ports } = fakePorts(
      {
        shift_signups: [
          { id: "r1", shift_id: "shift-1", user_id: "m1" },
          { id: "r2", shift_id: "shift-1", user_id: "m1" },
        ],
      },
      new Map([["shift-1", "event-2072"]]),
    );
    ports.writeYearEventRows = async () => ({
      insertedIds: ["t2"],
      archivedEventIds: [],
      changedYears: [],
      rowEvents: [null, "event-2072"],
      missingParents: ["shift", null],
    });

    const result = await runMigration(plan([table("shift_signups", ["shift_id", "user_id"], false)]), "org-1", ports);

    expect(resultOf(result, "shift_signups")).toMatchObject({
      read: 2,
      inserted: 1,
      skipped: 1,
      status: "incomplete",
      notAttempted: { parent_missing: 1 },
      warnings: [
        "1 shift_signups row(s) were not imported: their shift is not in this organization. Restore the shift or correct its mapping, then re-run shift_signups.",
      ],
    });
    expectEveryRowCoded(result);
  });

  it("keeps a child with no participation under a live parent event retryable", async () => {
    const { ports } = fakePorts(
      { shift_signups: [{ id: "r1", shift_id: "shift-1", user_id: "m2" }] },
      new Map([["shift-1", "event-2072"]]),
    );
    ports.loadArchivedEvents = async () => new Set();

    const result = await runMigration(plan([table("shift_signups", ["shift_id", "user_id"], false)]), "org-1", ports);

    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "incomplete",
      notAttempted: { no_participation: 1 },
    });
    expectEveryRowCoded(result);
  });
});

// 22 (#2512): no fee assignment, main or fan-out, leaves the run without a count and a reason, in any
// table order a plan or a re-run can produce.
describe("every fee assignment is accounted for, in any table order", () => {
  const members: TableMapping = {
    sourceTable: "profiles",
    targetTable: "profiles",
    enabled: true,
    idStrategy: { kind: "source_column", column: "auth_user_id" },
    columns: [
      { kind: "org_id", targetColumn: "org_id" },
      { kind: "copy", sourceColumn: "email", targetColumn: "email" },
    ],
    fkRemaps: [],
    fanouts: [
      {
        sourceColumn: "fee_tier_id",
        targetTable: "fee_assignments",
        whenNull: "skip",
        parentUserIdColumn: "user_id",
        yearColumn: "year",
        yearFrom: "year_joined_or_created_at",
        columns: [{ kind: "org_id", targetColumn: "org_id" }],
      },
    ],
  };
  const campYears = table("member_camp_years", ["user_id"]);
  const fees: TableMapping = {
    ...table("fee_assignments", ["fee_tier_id"]),
    fkRemaps: [
      {
        sourceColumn: "member_id",
        targetColumn: "user_id",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: "skip_row",
      },
    ],
  };
  const sources: Record<string, SourceRow[]> = {
    profiles: [
      { id: "src-1", auth_user_id: "m1", email: "a@x", fee_tier_id: "tier-x", year_joined: 2072 },
      // No year_joined and no created_at: its fan-out row has no year to carry.
      { id: "src-2", auth_user_id: "m2", email: "b@x", fee_tier_id: "tier-y" },
    ],
    member_camp_years: [{ id: "cy-1", year: 2072, user_id: "m1" }],
    fee_assignments: [
      { id: "f1", year: 2072, member_id: "src-1" },
      { id: "f2", year: null, member_id: "src-gone" },
      { id: "f3", year: 2072, member_id: "src-1", fee_tier_id: "tier-missing" },
      { id: "f4", year: null, member_id: "src-2", fee_tier_id: "tier-2072" },
      { id: "f5", year: 2071, member_id: "src-1" },
    ],
  };
  const disabled = (mapping: TableMapping): TableMapping => ({ ...mapping, enabled: false });
  const cases: [string, TableMapping[], Set<TableMapping["targetTable"]> | undefined, boolean][] = [
    ["the default order", [members, campYears, fees], undefined, true],
    ["fee assignments listed first", [fees, campYears, members], undefined, true],
    ["camp years disabled", [members, disabled(campYears), fees], undefined, true],
    ["profiles disabled (members from an earlier run)", [disabled(members), campYears, fees], undefined, false],
    [
      "a re-run of only fee_assignments",
      [members, campYears, fees],
      new Set<TableMapping["targetTable"]>(["fee_assignments"]),
      false,
    ],
  ];

  it.each(cases)("%s", async (_label, tables, only, producerRuns) => {
    const { ports, written } = fakePorts(sources);
    const earlier = new Map([
      ["src-1", "m1"],
      ["src-2", "m2"],
    ]);
    // Camp years outside this run were imported earlier: cy-1 is in their id map, so m1 holds nothing.
    const campYearsRun = tables.some((t) => t.targetTable === "member_camp_years" && t.enabled) && !only;
    const earlierCampYears = new Map(campYearsRun ? [] : [["cy-1", "t-cy-1"]]);
    ports.loadLookup = async (key) => {
      if (key === "member_camp_years") return earlierCampYears;
      return key === "profiles" && !producerRuns ? earlier : new Map();
    };
    ports.writeCampYearRows = async (entries) => ({
      insertedIds: entries.map((e) => e.sourceUuid),
      refused: 0,
      closed: 0,
      warnings: [],
    });

    const result = await runMigration(plan(tables), "org-1", ports, only ? { only } : {});

    expectEveryRowCoded(result);
    const t = resultOf(result, "fee_assignments");
    // f1 and f5 are written; f2, f3 and f4 are not attempted, each with its reason and a line.
    expect(t).toMatchObject({
      read: 5,
      inserted: 2,
      skipped: 3,
      conflicts: 0,
      notAttempted: { fk_unresolved: 1, fee_tier_missing: 1, no_annual_year: 1 },
      status: "incomplete",
    });
    expect(t?.warnings).toEqual(
      expect.arrayContaining([
        "1 fee_assignments row(s) with no year were not imported because member_id did not resolve (source f2). Import them, or remove them from the source.",
        "1 fee assignment(s) were not imported: their fee tier is not in this organization.",
      ]),
    );
    expect(t?.unfinished).toEqual([
      expect.stringContaining("with no year they cannot be kept annual"),
      expect.stringContaining("(fk unresolved)"),
      expect.stringContaining("(fee tier missing)"),
    ]);
    // The fan-out rows belong to profiles: written, or named with a reason, only when profiles runs.
    const fanoutRows = (written.fee_assignments ?? []).filter(
      (row) => row.fee_tier_id === undefined && row.year === 2072,
    );
    if (!producerRuns) {
      expect(resultOf(result, "profiles")).toBeUndefined();
      return;
    }
    expect(fanoutRows.map((row) => row.user_id)).toContain("m1");
    // Copilot (#2512): a fan-out row with no year is left for a re-run of its producer, never a warning.
    expect(resultOf(result, "profiles")).toMatchObject({
      status: "incomplete",
      incompleteReasons: expect.arrayContaining(["year_underivable"]),
      unfinished: expect.arrayContaining([
        "1 fee_assignments row(s) of profiles were not imported: no year could be derived (year_joined_or_created_at) (source src-2). Nothing was recorded for them; give the source rows a year, then re-run profiles.",
      ]),
    });
    expect(resultOf(result, "profiles")?.warnings ?? []).not.toEqual(
      expect.arrayContaining([expect.stringContaining("no year could be derived")]),
    );
  });
});

describe("every skipped row has a reason code (22, #2512)", () => {
  it("codes the rows the plan's own filter excludes, with no warning line", async () => {
    const payer: TableMapping = {
      ...table("shelter_payer_requests", ["requester_id", "payer_id"]),
      rowTransform: "wafw_shelter_payer_request",
    };
    const { ports } = fakePorts({
      shelter_payer_requests: [
        {
          id: "p1",
          year: 2072,
          status: "pending",
          shelter_id: null,
          requested_payer_user_id: "m1",
          requester_id: "m1",
          payer_id: "m1",
        },
        // A shelter assignment in the same source table: the payer request mapping does not select it.
        { id: "a1", year: 2072, status: "assigned", shelter_id: "s1", requester_id: "m1", payer_id: "m1" },
      ],
    });

    const result = await runMigration(plan([payer]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(resultOf(result, "shelter_payer_requests")).toMatchObject({
      read: 2,
      inserted: 1,
      skipped: 1,
      notAttempted: { filtered_by_plan: 1 },
    });
    expect(resultOf(result, "shelter_payer_requests")?.warnings).toBeUndefined();
  });

  it("leaves no fan-out row for a parent the plan's own filter excluded", async () => {
    const payer: TableMapping = {
      ...table("shelter_payer_requests", ["requester_id", "payer_id"]),
      rowTransform: "wafw_shelter_payer_request",
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "dues_payments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const { ports } = fakePorts({
      shelter_payer_requests: [
        // Excluded by the payer-request filter: a final skip, so its fan-out row is not left for a re-run.
        {
          id: "a1",
          year: 2072,
          status: "assigned",
          shelter_id: "s1",
          requester_id: "m1",
          payer_id: "m1",
          fee_tier_id: "t",
        },
      ],
    });

    const result = await runMigration(plan([payer]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(resultOf(result, "shelter_payer_requests")).toMatchObject({
      status: "done",
      notAttempted: { filtered_by_plan: 1 },
    });
    expect(resultOf(result, "shelter_payer_requests")?.unfinished).toBeUndefined();
  });

  it("codes already-imported rows and refused participations on a re-run", async () => {
    const { ports } = fakePorts({
      bike_rentals: [
        { id: "r1", year: 2072, member_id: "m1" },
        { id: "r2", year: 2072, member_id: "m2" },
        { id: "r3", year: 2072, member_id: "m1" },
      ],
    });
    ports.loadLookup = async (key) => (key === "bike_rentals" ? new Map([["r3", "t3"]]) : new Map());

    const result = await runMigration(plan([table("bike_rentals", ["member_id"])]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(resultOf(result, "bike_rentals")).toMatchObject({
      read: 3,
      inserted: 1,
      skipped: 2,
      notAttempted: { already_imported: 1, no_participation: 1 },
    });
  });

  // 22 (#2512): every fan-out exit that leaves a row for a re-run leaves its producer retryable.
  describe("a fan-out row left for a retryable reason", () => {
    const members: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "source_column", column: "auth_user_id" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "fee_assignments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const sources = {
      profiles: [{ id: "src-1", auth_user_id: "m1", fee_tier_id: "tier-x", year_joined: 2072 }],
      member_camp_years: [{ id: "cy-1", year: 2072, user_id: "m1" }],
    };

    it("leaves the producer incomplete when the writer withholds the row for a changed year", async () => {
      const { ports } = fakePorts(sources);
      const writeEvent = ports.writeYearEventRows;
      ports.writeYearEventRows = async (name, rows, ...rest) => {
        if (name === "fee_assignments") return { insertedIds: [], archivedEventIds: [], changedYears: [2072] };
        if (!writeEvent) throw new Error("no writer");
        return writeEvent(name, rows, ...rest);
      };

      const result = await runMigration(plan([members]), "org-1", ports);

      expect(resultOf(result, "profiles")).toMatchObject({
        status: "incomplete",
        incompleteReasons: ["year_changed"],
        unfinished: [expect.stringContaining("fee_assignments row(s) of profiles were not imported (year changed)")],
      });
    });

    it("leaves the producer incomplete when a deferred fan-out throws after camp years", async () => {
      const { ports, written } = fakePorts(sources);
      ports.writeCampYearRows = async (entries) => ({
        insertedIds: entries.map((e) => e.sourceUuid),
        refused: 0,
        closed: 0,
        warnings: [],
      });
      const writeEvent = ports.writeYearEventRows;
      ports.writeYearEventRows = async (name, rows, ...rest) => {
        if (name === "fee_assignments") throw new Error("fan-out write failed");
        if (!writeEvent) throw new Error("no writer");
        return writeEvent(name, rows, ...rest);
      };

      const result = await runMigration(plan([members, table("member_camp_years", ["user_id"])]), "org-1", ports);

      expect(written.fee_assignments ?? []).toEqual([]);
      expect(resultOf(result, "profiles")).toMatchObject({
        status: "incomplete",
        incompleteReasons: ["fanout_failed"],
        unfinished: [expect.stringContaining("fan-out write failed")],
      });
    });
  });

  // Copilot (#2512): a re-run must write the fan-out its first run held. An already-imported
  // auth_provisioned member is not provisioned again, so its fan-out finds the parent in the id map.
  it("writes on a re-run the fan-out of an auth_provisioned member that the first run held", async () => {
    const members: TableMapping = {
      sourceTable: "profiles",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "auth_provisioned", column: "auth_user_id" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "email", targetColumn: "email" },
      ],
      fkRemaps: [],
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "fee_assignments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const { ports, written } = fakePorts({
      profiles: [{ id: "src-1", auth_user_id: "src-auth-1", email: "a@x", fee_tier_id: "tier-x", year_joined: 2072 }],
      member_camp_years: [{ id: "cy-1", year: 2072, user_id: "m1" }],
    });
    // A durable id map across the two runs: only inserted rows are recorded.
    const idMaps = new Map<string, Map<string, string>>();
    const record = (idMap: IdMapWrite, insertedIds: readonly string[]) => {
      const map = idMaps.get(idMap.mapKey) ?? new Map<string, string>();
      for (const entry of insertedEntries(idMap, insertedIds)) map.set(entry.sourceUuid, entry.targetId);
      idMaps.set(idMap.mapKey, map);
    };
    ports.loadLookup = async (key) => new Map(idMaps.get(key) ?? []);
    ports.provisionAuthUsers = async (pending) => new Map(pending.map((m) => [m.sourceMemberId, "m1"]));
    const writeRows = ports.writeRows;
    ports.writeRows = async (name, rows, idMap) => {
      const ids = await writeRows(name, rows, idMap);
      record(idMap, ids);
      return ids;
    };
    const writeEvent = ports.writeYearEventRows;
    ports.writeYearEventRows = async (name, rows, idMap, ...rest) => {
      if (!writeEvent) throw new Error("no writer");
      const result = await writeEvent(name, rows, idMap, ...rest);
      record(idMap, result.insertedIds);
      return result;
    };
    let campYearsRepaired = false;
    ports.writeCampYearRows = async (entries) => {
      if (!campYearsRepaired) throw new Error("camp years unavailable");
      return { insertedIds: entries.map((e) => e.sourceUuid), refused: 0, closed: 0, warnings: [] };
    };
    const twoTables = plan([members, table("member_camp_years", ["user_id"])]);

    const first = await runMigration(twoTables, "org-1", ports);
    expect(written.fee_assignments ?? []).toEqual([]);
    expect(resultOf(first, "profiles")).toMatchObject({
      status: "incomplete",
      incompleteReasons: ["camp_years_failed"],
    });

    campYearsRepaired = true;
    const second = await runMigration(twoTables, "org-1", ports);

    expect(written.fee_assignments?.map((row) => [row.user_id, row.event_id])).toEqual([["m1", "event-2072"]]);
    expect(resultOf(second, "profiles")).toMatchObject({ status: "done", notAttempted: { already_imported: 1 } });
    expectEveryRowCoded(second);
  });

  // 22 (#2512): a fan-out that throws after its producer's rows committed keeps their counts.
  it("reports the main counts of a table whose fan-out failed after its rows were written", async () => {
    const tags: TableMapping = {
      ...table("member_tags", ["auth_user_id"]),
      fanouts: [
        {
          sourceColumn: "fee_tier_id",
          targetTable: "fee_assignments",
          whenNull: "skip",
          parentUserIdColumn: "user_id",
          yearColumn: "year",
          yearFrom: "year_joined_or_created_at",
          columns: [{ kind: "org_id", targetColumn: "org_id" }],
        },
      ],
    };
    const { ports, written } = fakePorts({
      member_tags: [
        { id: "t1", year: 2072, auth_user_id: "m1", fee_tier_id: "tier-x", year_joined: 2072 },
        { id: "t2", year: 2072, auth_user_id: "m2" },
      ],
    });
    const writeEvent = ports.writeYearEventRows;
    ports.writeYearEventRows = async (name, rows, ...rest) => {
      if (name === "fee_assignments") throw new Error("fan-out write failed");
      if (!writeEvent) throw new Error("no writer");
      return writeEvent(name, rows, ...rest);
    };
    ports.loadLookup = async (key) => (key === "profiles" ? new Map([["t1", "m1"]]) : new Map());

    const result = await runMigration(plan([tags]), "org-1", ports);

    expect(written.member_tags).toHaveLength(2);
    expectEveryRowCoded(result);
    expect(resultOf(result, "member_tags")).toMatchObject({
      status: "error",
      writtenBeforeError: true,
      read: 2,
      inserted: 2,
      skipped: 0,
      error: expect.stringContaining("fee_assignments fan-out failed after 2 member_tags row(s) were written"),
    });
  });
});

// 22 (#2512, Copilot): a participation still to come is keyed by member and year, not only by event.
// An event-less financial row (its year has no event, so it would import annual) for a member whose
// camp-year row of that year is left for a re-run is held, on the main-row and the fan-out paths.
describe("an event-less financial row of a member whose camp year is still to come", () => {
  const campYears = table("member_camp_years", ["user_id"]);
  const scholarships = table("scholarships", ["user_id"]);
  const members: TableMapping = {
    sourceTable: "profiles",
    targetTable: "profiles",
    enabled: true,
    idStrategy: { kind: "source_column", column: "auth_user_id" },
    columns: [{ kind: "org_id", targetColumn: "org_id" }],
    fkRemaps: [],
    fanouts: [
      {
        sourceColumn: "fee_tier_id",
        targetTable: "fee_assignments",
        whenNull: "skip",
        parentUserIdColumn: "user_id",
        yearColumn: "year",
        yearFrom: "year_joined_or_created_at",
        columns: [{ kind: "org_id", targetColumn: "org_id" }],
      },
    ],
  };
  // 2071 has no camp-year event (`missing`): its financial rows would be written annual.
  const sources = {
    profiles: [{ id: "src-1", auth_user_id: "m1", fee_tier_id: "tier-x", year_joined: 2071 }],
    member_camp_years: [{ id: "cy-1", year: 2071, user_id: "m1" }],
    scholarships: [
      { id: "s1", year: 2071, user_id: "m1" },
      { id: "s2", year: 2071, user_id: "m2" },
    ],
  };
  // The writer refuses cy-1 for a retryable reason: it stays out of the id map.
  const refusingCampYears = (ports: RunnerPorts) => {
    ports.writeCampYearRows = async () => ({ insertedIds: [], refused: 1, closed: 0, warnings: ["cy-1 refused"] });
  };

  it("holds the main row when this run's camp years leave the member's row unwritten", async () => {
    const { ports, written } = fakePorts(sources);
    refusingCampYears(ports);

    const result = await runMigration(plan([campYears, scholarships]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(written.scholarships?.map((row) => row.user_id)).toEqual(["m2"]);
    expect(resultOf(result, "scholarships")).toMatchObject({
      status: "incomplete",
      notAttempted: { held_year: 1 },
      incompleteReasons: expect.arrayContaining(["held_year"]),
    });
  });

  it("holds the main row when camp years are not in this run and the row has not imported", async () => {
    const { ports, written } = fakePorts(sources);

    const result = await runMigration(plan([{ ...campYears, enabled: false }, scholarships]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(written.scholarships?.map((row) => row.user_id)).toEqual(["m2"]);
    expect(resultOf(result, "scholarships")).toMatchObject({ status: "incomplete", notAttempted: { held_year: 1 } });
  });

  it("holds the fan-out row, leaving its producer incomplete", async () => {
    const { ports, written } = fakePorts(sources);
    refusingCampYears(ports);

    const result = await runMigration(plan([members, campYears]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(written.fee_assignments ?? []).toEqual([]);
    expect(resultOf(result, "profiles")).toMatchObject({
      status: "incomplete",
      incompleteReasons: expect.arrayContaining(["held_year"]),
    });
  });

  it("writes the row annual once the member's camp-year row is in", async () => {
    const { ports, written } = fakePorts(sources);
    ports.writeCampYearRows = async (entries) => ({
      insertedIds: entries.map((e) => e.sourceUuid),
      refused: 0,
      closed: 0,
      warnings: [],
    });
    ports.loadLookup = async (key) => (key === "member_camp_years" ? new Map([["cy-1", "t-cy-1"]]) : new Map());

    const result = await runMigration(plan([campYears, scholarships]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(written.scholarships?.map((row) => [row.user_id, row.event_id ?? null])).toEqual([
      ["m1", null],
      ["m2", null],
    ]);
    expect(resultOf(result, "scholarships")?.status).toBe("done");
  });
});

// 22 (#2512, Copilot): a table whose only unwritten rows are final ends `done`, whatever year they
// carry; a row left for a retryable reason leaves it `incomplete`. One fixture per final cause.
describe("a table whose only unwritten rows are final", () => {
  const rentals = table("bike_rentals", ["member_id"]);
  const payer: TableMapping = {
    ...table("shelter_payer_requests", ["requester_id", "payer_id"]),
    rowTransform: "wafw_shelter_payer_request",
  };
  const written2072 = { id: "r1", year: 2072, member_id: "m1" };
  // 2073's mapping is unresolved (retryable); 2074's names an archived event (closed).
  const withYears = (ports: RunnerPorts) => {
    const base = ports.resolveYearEvent;
    ports.resolveYearEvent = async (year) => {
      if (year === 2073) return { status: "blocked", reason: "camp_year_event_mapping_unresolved" };
      if (year === 2074) return { status: "blocked", reason: "camp_year_event_archived", archived: true };
      if (!base) throw new Error("no resolver");
      return base(year);
    };
  };
  const finalized = { reason: "2071 is finalized in PlayaOS, so its event is read-only", closed: true };
  const cases: {
    label: string;
    mapping: TableMapping;
    rows: SourceRow[];
    imported?: [string, string][];
    code: NotAttemptedReason;
    status: "done" | "incomplete";
  }[] = [
    {
      label: "a closed year (finalized)",
      mapping: rentals,
      rows: [written2072, { id: "r2", year: 2071, member_id: "m1" }],
      code: "year_closed",
      status: "done",
    },
    {
      label: "a closed year (its event archived)",
      mapping: rentals,
      rows: [written2072, { id: "r2", year: 2074, member_id: "m1" }],
      code: "year_closed",
      status: "done",
    },
    {
      label: "an already-imported row of a refused year",
      mapping: rentals,
      rows: [written2072, { id: "r2", year: 2073, member_id: "m1" }],
      imported: [["r2", "t2"]],
      code: "already_imported",
      status: "done",
    },
    {
      label: "another mapping's row of a refused year",
      mapping: payer,
      rows: [
        {
          id: "p1",
          year: 2072,
          status: "pending",
          shelter_id: null,
          requested_payer_user_id: "m1",
          requester_id: "m1",
          payer_id: "m1",
        },
        { id: "a1", year: 2073, status: "assigned", shelter_id: "s1", requester_id: "m1", payer_id: "m1" },
      ],
      code: "filtered_by_plan",
      status: "done",
    },
    {
      label: "a row of a refused year not yet imported (retryable)",
      mapping: rentals,
      rows: [written2072, { id: "r2", year: 2073, member_id: "m1" }],
      code: "year_refused",
      status: "incomplete",
    },
  ];

  it.each(cases)("$label: $code, $status", async ({ mapping, rows, imported, code, status }) => {
    const { ports } = fakePorts({ [mapping.sourceTable]: rows });
    withYears(ports);
    ports.resolveCampYears = async () => ({ refused: new Map([[2071, finalized]]), warnings: [] });
    ports.loadLookup = async (key) => (key === mapping.sourceTable ? new Map(imported ?? []) : new Map());

    const result = await runMigration(plan([mapping]), "org-1", ports);

    expectEveryRowCoded(result);
    expect(resultOf(result, mapping.targetTable)).toMatchObject({
      inserted: 1,
      skipped: 1,
      notAttempted: { [code]: 1 },
      status,
    });
  });
});
