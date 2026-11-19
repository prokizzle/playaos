/**
 * The finalize contract, checked against the runner itself (22, #2512): a row the runner codes final
 * is never pending, and a row it leaves retryable (or errors on) always is. Each case runs the runner,
 * then finalize's pending count, over one shared target state, so they must agree on which parent a
 * group C row names under every remap the plan allows, and on a group B row's event checks.
 *
 * The custom plan's source names differ from WAFW's (`volunteer_signups`, `volunteers`), as a custom
 * source's do, so finalize under the default plan reads only what the run recorded.
 */
import { describe, expect, it } from "vitest";

import { KEY_TABLE_KEY, tableBindingId } from "./migration-key-bindings";
import { memberKeyOf } from "./migration-key-ownership";
import type { FkRemap, MappingPlan, TableMapping } from "./migration-mapping-types";
import { mappingOfRequirement, requirementOf } from "./migration-requirements";
import {
  NOT_ATTEMPTED_DISPOSITION,
  type NotAttemptedReason,
  type RunnerPorts,
  runMigration,
  type SourceRow,
  type TargetRow,
} from "./migration-runner";
import { importedYearPending } from "./migration-year-pending";

const YEAR = 2072;
/** The custom source's names: not WAFW's, so the default plan maps none of them. */
const SIGNUPS_SOURCE = "volunteer_signups";
const MEMBERS_SOURCE = "volunteers";
/** The target shift every mapped source shift resolves to, and the profile of member `m1`. */
const SHIFT = "shift-target";
const PROFILE = "profile-1";

type ParentState = "live" | "no_participation" | "archived" | "missing" | "unmapped";

interface Remap {
  /** How the plan turns the source row's shift reference into the target shift id. */
  name: string;
  shiftColumns: TableMapping["columns"];
  shiftRemaps: FkRemap[];
  /** The source row's shift value for a parent the id map holds, and for one it does not. */
  shiftRef: { mapped: string; unmapped: string };
  /** The member's source id and remap. */
  user: { id: string; onUnresolved: FkRemap["onUnresolved"] };
  /**
   * The plan writes the parent reference other than through the parent's import, so the runner refuses
   * it before anything is written (`reference_unowned`). A recorded requirement can still carry it.
   */
  refused?: true;
  /**
   * A key the plan's remap resolves shifts through that imports no shifts, seeded with the shifts id
   * map's entries: the worst case, where the key resolves the row to a real (archived) shift.
   */
  foreignKey?: string;
}

const viaShifts = (onUnresolved: FkRemap["onUnresolved"] = "skip_row"): FkRemap => ({
  sourceColumn: "shift_id",
  targetColumn: "shift_id",
  resolveVia: "table_id",
  mapKey: "shifts",
  onUnresolved,
});

const REMAPS: Remap[] = [
  {
    name: "table_id remap through the id map",
    shiftColumns: [],
    shiftRemaps: [viaShifts()],
    shiftRef: { mapped: "src-shift", unmapped: "src-other" },
    user: { id: "m1", onUnresolved: "skip_row" },
  },
  {
    name: "raw copy of a target id",
    shiftColumns: [{ kind: "copy", sourceColumn: "shift_id", targetColumn: "shift_id" }],
    shiftRemaps: [],
    shiftRef: { mapped: SHIFT, unmapped: "src-other" },
    user: { id: "m1", onUnresolved: "skip_row" },
    refused: true,
  },
  {
    name: "a constant parent",
    shiftColumns: [{ kind: "constant", targetColumn: "shift_id", value: SHIFT }],
    shiftRemaps: [],
    shiftRef: { mapped: "ignored", unmapped: "ignored" },
    user: { id: "m1", onUnresolved: "skip_row" },
    refused: true,
  },
  // Copilot r4562590050: a remap through a key that does not import shifts. The runner refuses it;
  // finalize, reading a requirement whose remap the run never proved owned, keeps the row pending
  // even though the key holds entries that resolve it to an archived shift.
  ...(
    [
      ["an undeclared shifts key", "shifts_v2"],
      ["another table's key", "payments"],
      ["a free-text key with lookup entries", "anything-goes"],
    ] as const
  ).map(
    ([label, key]): Remap => ({
      name: `table_id remap through ${label}`,
      shiftColumns: [],
      shiftRemaps: [{ ...viaShifts(), mapKey: key }],
      shiftRef: { mapped: "src-shift", unmapped: "src-other" },
      user: { id: "m1", onUnresolved: "skip_row" },
      refused: true,
      foreignKey: key,
    }),
  ),
  {
    // Two remaps onto one column, each through a key that imports shifts: the runner applies both in
    // order, so the last one decides. The first reads a source column the row lacks, so alone it would
    // set NULL. (A disabled mapping's key no longer counts as importing shifts: #2512, A1.)
    name: "two remaps onto shift_id, the last through the id map",
    shiftColumns: [],
    shiftRemaps: [{ ...viaShifts("set_null"), sourceColumn: "previous_shift_id" }, viaShifts()],
    shiftRef: { mapped: "src-shift", unmapped: "src-other" },
    user: { id: "m1", onUnresolved: "skip_row" },
  },
  {
    // WAFW's shelter_assignments shape: the member does not resolve, so the runner drops the row.
    name: "an unresolved skip_row member",
    shiftColumns: [],
    shiftRemaps: [viaShifts()],
    shiftRef: { mapped: "src-shift", unmapped: "src-other" },
    user: { id: "m-unknown", onUnresolved: "skip_row" },
  },
  {
    name: "an unresolved fail member",
    shiftColumns: [],
    shiftRemaps: [viaShifts()],
    shiftRef: { mapped: "src-shift", unmapped: "src-other" },
    user: { id: "m-unknown", onUnresolved: "fail" },
  },
];

const STATES: ParentState[] = ["live", "no_participation", "archived", "missing", "unmapped"];

/** The parent's event per state; `missing` and `unmapped` have no target shift. */
const EVENT: Record<ParentState, string | null> = {
  live: "event-live",
  no_participation: "event-other",
  archived: "event-old",
  missing: null,
  unmapped: null,
};

function planOf(remap: Remap): MappingPlan {
  const signups: TableMapping = {
    sourceTable: SIGNUPS_SOURCE,
    targetTable: "shift_signups",
    enabled: true,
    idStrategy: { kind: "auto" },
    columns: [{ kind: "org_id", targetColumn: "org_id" }, ...remap.shiftColumns],
    fkRemaps: [
      ...remap.shiftRemaps,
      {
        sourceColumn: "user_id",
        targetColumn: "user_id",
        resolveVia: "member_id_to_profile_id",
        onUnresolved: remap.user.onUnresolved,
      },
    ],
  };
  // Disabled: its id map seeds the member lookup, as for an import whose members came earlier.
  const members: TableMapping = {
    sourceTable: MEMBERS_SOURCE,
    targetTable: "profiles",
    enabled: false,
    idStrategy: { kind: "auto" },
    columns: [],
    fkRemaps: [],
  };
  return { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [members, signups] };
}

/** One target state both the runner and pending read, with the id maps the runner's write fills. */
function world(remap: Remap, state: ParentState) {
  const event = EVENT[state];
  const idMaps = new Map<string, Map<string, string>>([
    [MEMBERS_SOURCE, new Map([["m1", PROFILE]])],
    // The earlier import that wrote the members bound their key to profiles (#2512).
    [KEY_TABLE_KEY, new Map([[MEMBERS_SOURCE, tableBindingId("profiles")]])],
    ["shifts", new Map(state === "unmapped" || state === "missing" ? [] : [["src-shift", SHIFT]])],
  ]);
  // A missing parent is in the id map, but its target row is gone.
  if (state === "missing") idMaps.get("shifts")?.set("src-shift", SHIFT);
  if (remap.foreignKey) idMaps.set(remap.foreignKey, new Map(idMaps.get("shifts")));
  const parentEvents = new Map<string, string | null>(event ? [[SHIFT, event]] : []);
  const shiftRef = state === "unmapped" ? remap.shiftRef.unmapped : remap.shiftRef.mapped;
  const sources: Record<string, SourceRow[]> = {
    [SIGNUPS_SOURCE]: [{ id: "row-1", shift_id: shiftRef, user_id: remap.user.id, year: YEAR }],
  };
  const writes = { count: 0 };
  const ports: RunnerPorts = {
    readSource: async (name) => sources[name] ?? [],
    writeRows: async () => {
      throw new Error("a group C child goes through the event-checked writer");
    },
    loadLookup: async (key) => new Map(idMaps.get(key) ?? []),
    provisionAuthUsers: async () => new Map(),
    loadParticipations: async (eventIds, profileIds) =>
      new Set(eventIds.includes("event-live") && profileIds.includes(PROFILE) ? [`event-live:${PROFILE}`] : []),
    loadParentEvents: async (_table, ids) => new Map([...parentEvents].filter(([id]) => ids.includes(id))),
    loadArchivedEvents: async (ids) => new Set(ids.filter((id) => id === "event-old")),
    // The real writer's contract: a row whose parent is not in the org is withheld and named.
    writeYearEventRows: async (_table, rows: TargetRow[], idMap) => {
      writes.count += 1;
      const missingParents = rows.map((row) => (parentEvents.has(String(row.shift_id)) ? null : "shift"));
      const written = rows.filter((_row, i) => missingParents[i] === null);
      const map = idMaps.get(idMap.mapKey) ?? new Map<string, string>();
      for (const entry of idMap.entries.filter((_e, i) => missingParents[i] === null))
        map.set(entry.sourceUuid, entry.targetId);
      idMaps.set(idMap.mapKey, map);
      return {
        insertedIds: written.map((row) => String(row.id)),
        archivedEventIds: [],
        changedYears: [],
        rowEvents: rows.map((row) => parentEvents.get(String(row.shift_id)) ?? null),
        missingParents,
      };
    },
  };
  return { ports, writes, idMaps };
}

/** The runner's verdict on the one row: written, a not-attempted code, or a table error. */
async function runnerVerdict(plan: MappingPlan, ports: RunnerPorts): Promise<"written" | "error" | NotAttemptedReason> {
  const result = await runMigration(plan, "org-1", ports);
  const signups = result.tables.find((t) => t.targetTable === "shift_signups");
  if (!signups || signups.status === "error") return "error";
  if (signups.inserted === 1) return "written";
  const reasons = Object.entries(signups.notAttempted ?? {}).filter(([, n]) => (n ?? 0) > 0);
  expect(reasons, "one coded reason for the one row").toHaveLength(1);
  return reasons[0]?.[0] as NotAttemptedReason;
}

/**
 * Finalize's verdict: under the run's own plan, or, as production calls it, under the default plan
 * with only what the run recorded (`recordImportProvenance`: each enabled mapping's requirement).
 */
async function pendingVerdict(plan: MappingPlan, ports: RunnerPorts, finalizePlan: "run" | "default") {
  const sourceTables = new Set([SIGNUPS_SOURCE]);
  const result =
    finalizePlan === "run"
      ? await importedYearPending(YEAR, ports, { sourceTables, attributions: new Map(), requirements: [] }, plan)
      : await importedYearPending(YEAR, ports, {
          sourceTables,
          attributions: new Map(),
          requirements: recordedRequirements(plan),
        });
  return { pending: result.total > 0, excluded: result.excluded.length > 0 };
}

/**
 * The requirements a run of `plan` records, read back as finalize reads them, with the ownership
 * evidence the run proves from `plan` (`recordImportProvenance`).
 */
function recordedRequirements(plan: MappingPlan) {
  return plan.tables
    .filter((t) => t.enabled)
    .map((t) => mappingOfRequirement(requirementOf(t, memberKeyOf(plan), plan)));
}

describe("runner and finalize agree on a group C child (22, #2512)", () => {
  const cases = REMAPS.flatMap((remap) => STATES.map((state) => ({ remap, state })));
  const FINALIZE_PLANS = ["run", "default"] as const;

  // "default": finalize without the custom plan, as production runs it (Copilot 4559528417). The
  // recorded requirement alone must rebuild the row the run built, member map included.
  it.each(
    cases.flatMap((c) => FINALIZE_PLANS.map((finalizePlan) => [c.remap.name, c.state, finalizePlan, c] as const)),
  )("%s, parent %s, finalize under the %s plan", async (_name, _state, finalizePlan, c) => {
    const plan = planOf(c.remap);
    const { ports, writes, idMaps } = world(c.remap, c.state);
    if (c.remap.refused) {
      // The runner refuses the plan before anything is written; finalize, reading the same plan or its
      // record, still answers, and fails closed: no run wrote the row, so it is pending, never final.
      await expect(runMigration(plan, "org-1", ports)).rejects.toMatchObject({ reason: "reference_unowned" });
      expect({ writes: writes.count, recorded: idMaps.has(SIGNUPS_SOURCE) }).toEqual({ writes: 0, recorded: false });
      expect(await pendingVerdict(plan, ports, finalizePlan)).toEqual({ pending: true, excluded: false });
      return;
    }
    const verdict = await runnerVerdict(plan, ports);
    const { pending, excluded } = await pendingVerdict(plan, ports, finalizePlan);

    // Final ⇔ not pending; retryable (or a table error, which a re-run retries) ⇔ pending.
    const retryable =
      verdict === "error" || (verdict !== "written" && NOT_ATTEMPTED_DISPOSITION[verdict] === "retryable");
    expect({ verdict, pending }).toEqual({ verdict, pending: retryable });
    // Only a final row is listed as excluded, and every final row here is one (an archived parent).
    const final = verdict !== "written" && verdict !== "error" && !retryable;
    expect({ verdict, excluded }).toEqual({ verdict, excluded: final });
  });

  // Group C records written before REQUIREMENT_FORMAT (22 / Copilot overview on 5da764bc6). #2492's
  // stores `idStrategy: auto` and only its table-id parent; the others are older or intermediate
  // shapes. Each would call the archived child final, though its member never resolved. None carries
  // the marker, so none proves a row final, even when nothing else maps the key: under the default
  // plan, only the record decides (fail closed). Completeness is never read from which fields exist.
  const LEGACY_SHAPES: [string, (current: TableMapping) => Record<string, unknown>][] = [
    ["#2492's, with `auto` stored", (c) => ({ idStrategy: { kind: "auto" }, fkRemaps: c.fkRemaps.slice(0, 1) })],
    ["one with no id strategy", (c) => ({ fkRemaps: c.fkRemaps.slice(0, 1) })],
    [
      "one with its whole mapping but no member map",
      (c) => ({ idStrategy: c.idStrategy, columns: c.columns, fkRemaps: c.fkRemaps }),
    ],
  ];
  it.each(LEGACY_SHAPES.flatMap(([name, shape]) => FINALIZE_PLANS.map((plan) => [name, plan, shape] as const)))(
    "keeps a row pending that a legacy record %s would call final, under the %s plan",
    async (_name, finalizePlan, shape) => {
      const remap = REMAPS.find((r) => r.name === "an unresolved skip_row member") as Remap;
      const plan = planOf(remap);
      const { ports } = world(remap, "archived");
      const current = plan.tables.find((t) => t.targetTable === "shift_signups") as TableMapping;
      const older = mappingOfRequirement(
        JSON.stringify({
          sourceTable: current.sourceTable,
          targetTable: current.targetTable,
          enabled: true,
          columns: [],
          ...shape(current),
        }),
      );
      expect(older.partial).toBe(true);
      const context = { sourceTables: new Set([SIGNUPS_SOURCE]), attributions: new Map(), requirements: [older] };
      const result =
        finalizePlan === "run"
          ? await importedYearPending(YEAR, ports, context, plan)
          : await importedYearPending(YEAR, ports, context);
      expect({ total: result.total, excluded: result.excluded }).toEqual({ total: 1, excluded: [] });
      // No requirement proves the row final, so it is ordinary pending, not held by the legacy record.
      expect(result.legacyHeld).toBeUndefined();
    },
  );

  // Copilot r4560509310, pinned as today's behaviour: a re-run records the complete requirement,
  // which proves the child final, but the partial legacy record still counts it, so it stays pending
  // and is reported as held by the legacy record. Supersession (playa-0i3qp.11.139) changes this.
  it.each(FINALIZE_PLANS)(
    "keeps a legacy-held child pending after a complete re-run, named as legacy-held, under the %s plan",
    async (finalizePlan) => {
      const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
      const plan = planOf(remap);
      const { ports } = world(remap, "archived");
      expect(await runnerVerdict(plan, ports)).toBe("year_closed");
      const current = plan.tables.find((t) => t.targetTable === "shift_signups") as TableMapping;
      const legacy = mappingOfRequirement(
        JSON.stringify({
          sourceTable: current.sourceTable,
          targetTable: current.targetTable,
          enabled: true,
          idStrategy: { kind: "auto" },
          columns: [],
          fkRemaps: current.fkRemaps.slice(0, 1),
        }),
      );
      const context = {
        sourceTables: new Set([SIGNUPS_SOURCE]),
        attributions: new Map(),
        requirements: [legacy, ...recordedRequirements(plan)],
      };
      const result =
        finalizePlan === "run"
          ? await importedYearPending(YEAR, ports, context, plan)
          : await importedYearPending(YEAR, ports, context);
      expect({
        total: result.total,
        legacyHeld: result.legacyHeld,
        excluded: result.excluded,
        reasons: result.pending.map((t) => t.reason),
      }).toEqual({ total: 1, legacyHeld: 1, excluded: [], reasons: ["legacy_record"] });
    },
  );

  // The marker decides, not the fields: the current code's record of a resolved member's child under
  // an archived parent proves it final; the same record without the marker does not.
  it("excludes a final row only through a record that carries the format marker", async () => {
    const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
    const plan = planOf(remap);
    const { ports } = world(remap, "archived");
    expect(await runnerVerdict(plan, ports)).toBe("year_closed");
    const current = plan.tables.find((t) => t.targetTable === "shift_signups") as TableMapping;
    const recorded = requirementOf(current, memberKeyOf(plan), plan);
    const { format: _stripped, ...unmarked } = JSON.parse(recorded);
    const pendingWith = (json: string) =>
      importedYearPending(YEAR, ports, {
        sourceTables: new Set([SIGNUPS_SOURCE]),
        attributions: new Map(),
        requirements: [mappingOfRequirement(json)],
      });
    const whole = await pendingWith(recorded);
    expect({ total: whole.total, excluded: whole.excluded.length }).toEqual({ total: 0, excluded: 1 });
    const partial = await pendingWith(JSON.stringify(unmarked));
    expect({ total: partial.total, excluded: partial.excluded }).toEqual({ total: 1, excluded: [] });
    // Copilot r4562590050: the marked record without its remap's ownership evidence proves nothing.
    const parsed = JSON.parse(recorded) as { fkRemaps: Record<string, unknown>[] };
    expect(parsed.fkRemaps.find((fk) => fk.targetColumn === "shift_id")?.owns).toBe("shifts");
    const unproven = { ...parsed, fkRemaps: parsed.fkRemaps.map(({ owns: _owns, ...fk }) => fk) };
    const withoutEvidence = await pendingWith(JSON.stringify(unproven));
    expect({ total: withoutEvidence.total, excluded: withoutEvidence.excluded }).toEqual({ total: 1, excluded: [] });
  });

  // #2512 cross-run: the owner a run recorded must agree with the binding of its remap's key. An
  // earlier run that bound "shifts" to another table filled the key with that table's ids.
  it.each([
    ["the key bound to its recorded owner", "shifts", { total: 0, excluded: 1 }],
    ["the key bound to another table", "bike_types", { total: 1, excluded: 0 }],
  ] as const)("finalizes a recorded remap only with %s", async (_name, boundTo, expected) => {
    const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
    const plan = planOf(remap);
    const { ports: base } = world(remap, "archived");
    const ports = {
      ...base,
      loadLookup: async (key: string) =>
        key === KEY_TABLE_KEY
          ? new Map([
              ["shifts", tableBindingId(boundTo)],
              [MEMBERS_SOURCE, tableBindingId("profiles")],
            ])
          : base.loadLookup(key),
    };
    const current = plan.tables.find((t) => t.targetTable === "shift_signups") as TableMapping;
    const result = await importedYearPending(YEAR, ports, {
      sourceTables: new Set([SIGNUPS_SOURCE]),
      attributions: new Map(),
      requirements: [mappingOfRequirement(requirementOf(current, memberKeyOf(plan), plan))],
    });

    expect({ total: result.total, excluded: result.excluded.length }).toEqual(expected);
  });

  // A plan that maps no profiles resolves members through the default "profiles" key while that key
  // names profiles (22, #2512), and records it; finalize reads what it recorded. Copilot r4559883575
  // still holds: finalize never completes a record with a map its run did not use.
  const withoutProfiles = (name: string) => {
    const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
    const onUnresolved = (REMAPS.find((r) => r.name === name) as Remap).user.onUnresolved;
    const withMember = planOf({ ...remap, user: { id: "m1", onUnresolved } });
    const plan: MappingPlan = { ...withMember, tables: withMember.tables.filter((t) => t.targetTable !== "profiles") };
    return { remap, plan };
  };

  it.each(["an unresolved skip_row member", "an unresolved fail member"])(
    "resolves %s through the default profiles key after a WAFW import, and finalize agrees",
    async (name) => {
      const { remap, plan } = withoutProfiles(name);
      const base = world(remap, "archived").ports;
      // The default plan's member key holds m1, as after an earlier WAFW import.
      const ports: RunnerPorts = {
        ...base,
        loadLookup: async (key) => (key === "profiles" ? new Map([["m1", PROFILE]]) : base.loadLookup(key)),
      };
      const verdict = await runnerVerdict(plan, ports);
      expect(["fk_unresolved", "error"]).not.toContain(verdict);
      const { pending, excluded } = await pendingVerdict(plan, ports, "default");
      expect({ verdict, pending, excluded }).toEqual({ verdict, pending: false, excluded: true });
    },
  );

  it.each(["an unresolved skip_row member", "an unresolved fail member"])(
    "keeps pending %s after a custom-keyed import: the default key holds no member",
    async (name) => {
      const { remap, plan } = withoutProfiles(name);
      // The earlier import wrote m1 under its own key "volunteers", bound to profiles; "profiles" is empty.
      const { ports, idMaps } = world(remap, "archived");
      const verdict = await runnerVerdict(plan, ports);
      expect(["fk_unresolved", "error"]).toContain(verdict);
      // Nothing was written with a guessed member.
      expect(idMaps.get(SIGNUPS_SOURCE)?.size ?? 0).toBe(0);
      const { pending, excluded } = await pendingVerdict(plan, ports, "default");
      expect({ verdict, pending, excluded }).toEqual({ verdict, pending: true, excluded: false });
    },
  );

  // #2512 member map: the member key a run recorded must still name profiles when finalize reads it.
  // A later run may have bound an unbound key to another table and filled it with that table's ids.
  it.each([
    ["bound to profiles", "profiles", { total: 0, excluded: 1 }],
    ["bound to another table", "bike_types", { total: 1, excluded: 0 }],
  ] as const)("finalizes a recorded member remap only with its member key %s", async (_name, boundTo, expected) => {
    const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
    const plan = planOf(remap);
    const { ports: base } = world(remap, "archived");
    const ports = {
      ...base,
      loadLookup: async (key: string) =>
        key === KEY_TABLE_KEY
          ? new Map([
              ["shifts", tableBindingId("shifts")],
              [MEMBERS_SOURCE, tableBindingId(boundTo)],
            ])
          : base.loadLookup(key),
    };
    const current = plan.tables.find((t) => t.targetTable === "shift_signups") as TableMapping;
    const recorded = mappingOfRequirement(requirementOf(current, memberKeyOf(plan), plan));
    expect(recorded.memberMapKey).toBe(MEMBERS_SOURCE);

    const result = await importedYearPending(YEAR, ports, {
      sourceTables: new Set([SIGNUPS_SOURCE]),
      attributions: new Map(),
      requirements: [recorded],
    });

    expect({ total: result.total, excluded: result.excluded.length }).toEqual(expected);
  });

  // F7 (22, #2512): a child the participation hold would hold (here: this run's camp years failed) is
  // decided by its archived parent first. Held, it was coded retryable though no re-run can write it,
  // while finalize excluded it. A live parent's child is still held, and still pending.
  it.each(["archived", "live"] as const)(
    "decides a held child under a %s parent as finalize does, under both plans",
    async (state) => {
      const remap = REMAPS.find((r) => r.name === "table_id remap through the id map") as Remap;
      const base = planOf(remap);
      const campYears: TableMapping = {
        sourceTable: "volunteer_years",
        targetTable: "member_camp_years",
        enabled: true,
        idStrategy: { kind: "auto" },
        columns: [{ kind: "org_id", targetColumn: "org_id" }],
        fkRemaps: [],
      };
      const plan: MappingPlan = {
        ...base,
        tables: [base.tables[0] as TableMapping, campYears, ...base.tables.slice(1)],
      };
      const { ports: worldPorts } = world(remap, state);
      const ports: RunnerPorts = {
        ...worldPorts,
        provisionCampYears: async () => ({ refused: new Map(), warnings: [] }),
        writeCampYearRows: async () => {
          throw new Error("camp years unavailable");
        },
      };
      const verdict = await runnerVerdict(plan, ports);
      expect(verdict).toBe(state === "archived" ? "year_closed" : "camp_years_failed");
      for (const finalizePlan of FINALIZE_PLANS) {
        const { pending, excluded } = await pendingVerdict(plan, ports, finalizePlan);
        expect({ finalizePlan, pending, excluded }).toEqual({
          finalizePlan,
          pending: state !== "archived",
          excluded: state === "archived",
        });
      }
    },
  );

  // 22 (#2512): a complete record (current format) of a mapping that copies the parent id raw, as one
  // written before the runner refused it could be. Its row names an archived shift, so rebuilt from the
  // record it would be final. Finalize never uses such a record to call a row final: the row stays
  // pending under it (`underArchivedParent`), and the record is not reported as legacy.
  it.each(["raw copy of a target id", "a constant parent"])(
    "keeps pending a row a complete record with %s would call final",
    async (name) => {
      const remap = REMAPS.find((r) => r.name === name) as Remap;
      const plan = planOf(remap);
      const { ports } = world(remap, "archived");
      const requirements = recordedRequirements(plan);
      expect(requirements.map((r) => r.partial)).toEqual([undefined]);
      const result = await importedYearPending(YEAR, ports, {
        sourceTables: new Set([SIGNUPS_SOURCE]),
        attributions: new Map(),
        requirements,
      });
      expect({ total: result.total, excluded: result.excluded, legacyHeld: result.legacyHeld }).toEqual({
        total: 1,
        excluded: [],
        legacyHeld: undefined,
      });
    },
  );

  // Pins the matrix, so a case cannot silently stop exercising the path it names.
  it("covers every disposition the cases name", async () => {
    const seen = new Set<string>();
    for (const c of cases.filter((c) => !c.remap.refused)) {
      const { ports } = world(c.remap, c.state);
      seen.add(await runnerVerdict(planOf(c.remap), ports));
    }
    expect([...seen].sort()).toEqual(
      ["error", "fk_unresolved", "no_participation", "parent_missing", "written", "year_closed"].sort(),
    );
  });
});

/**
 * Group B: a fee assignment takes its year's event, or its fee tier's (`attributeTierEvents`); a member
 * with no participation in it is kept annual. The write rechecks every event the row came from
 * (`rowGuardEvents`), so an archived tier's event withholds the row even once it is annual
 * (Copilot 4559528366).
 */
describe("runner and finalize agree on a group B row (22, #2512)", () => {
  type Source = "year" | "tier";
  type EventState = "live" | "archived";

  const YEAR_EVENT = "event-year";
  const TIER_EVENT = "event-tier";

  /** What the runner must code, per source and state; participation never changes it. */
  const EXPECTED: Record<Source, Record<EventState, "written" | NotAttemptedReason>> = {
    // The year's own event archived closes the year; finalize does not evaluate a closed year again.
    year: { live: "written", archived: "year_closed" },
    // A tier's event archived in an open year: retryable by ruling (bead .11.118).
    tier: { live: "written", archived: "event_archived" },
  };

  function feePlan(source: Source): MappingPlan {
    const fees: TableMapping = {
      sourceTable: "fee_assignments",
      targetTable: "fee_assignments",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [
        { kind: "org_id", targetColumn: "org_id" },
        { kind: "copy", sourceColumn: "year", targetColumn: "year" },
      ],
      // Each parent reference comes through its parent's import (#2512); `feeWorld`'s id maps hold
      // the profile and the tier as themselves.
      fkRemaps: [
        {
          sourceColumn: "user_id",
          targetColumn: "user_id",
          resolveVia: "table_id",
          mapKey: "profiles",
          onUnresolved: "skip_row",
        },
        ...(source === "tier"
          ? [
              {
                sourceColumn: "fee_tier_id",
                targetColumn: "fee_tier_id",
                resolveVia: "table_id" as const,
                mapKey: "fee_tiers",
                onUnresolved: "skip_row" as const,
              },
            ]
          : []),
      ],
    };
    return { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [fees] };
  }

  /** The source's event in `state` (the year's stays live when the tier is the source). */
  function feeWorld(source: Source, state: EventState, participates: boolean) {
    const archived = new Set(state === "archived" ? [source === "year" ? YEAR_EVENT : TIER_EVENT] : []);
    const idMap = new Map<string, string>();
    const writes: (string | null)[][] = [];
    const ports: RunnerPorts = {
      readSource: async (name) =>
        name === "fee_assignments" ? [{ id: "fa-1", year: YEAR, user_id: PROFILE, fee_tier_id: "tier-1" }] : [],
      writeRows: async () => {
        throw new Error("a group B row goes through the event-checked writer");
      },
      loadLookup: async (key) =>
        new Map(
          key === "fee_assignments"
            ? idMap
            : key === "profiles"
              ? [[PROFILE, PROFILE]]
              : key === "fee_tiers"
                ? [["tier-1", "tier-1"]]
                : [],
        ),
      provisionAuthUsers: async () => new Map(),
      // An archived year event closes the year, as `campYearEvent` reports it.
      resolveYearEvent: async (year) =>
        year === YEAR
          ? {
              status: "mapped",
              event: { id: YEAR_EVENT, name: "Burn 2072", status: archived.has(YEAR_EVENT) ? "archived" : "draft" },
            }
          : { status: "missing" },
      loadFeeTierEvents: async (ids) => new Map(ids.filter((id) => id === "tier-1").map((id) => [id, TIER_EVENT])),
      loadParticipations: async (eventIds, profileIds) =>
        new Set(participates && profileIds.includes(PROFILE) ? eventIds.map((eventId) => `${eventId}:${PROFILE}`) : []),
      loadArchivedEvents: async (ids) => new Set(ids.filter((id) => archived.has(id))),
      // The real writer's contract: a row any of whose guard events is archived is withheld.
      writeYearEventRows: async (_table, rows: TargetRow[], write, guards) => {
        const rowGuards = rows.map((row, i) => [...(guards?.[i] ?? [String(row.event_id)])]);
        writes.push(...rowGuards);
        const open = rows.map((_row, i) => !(rowGuards[i] ?? []).some((id) => id !== null && archived.has(id)));
        for (const entry of write.entries.filter((_e, i) => open[i])) idMap.set(entry.sourceUuid, entry.targetId);
        return {
          insertedIds: rows.filter((_row, i) => open[i]).map((row) => String(row.id)),
          archivedEventIds: [...archived].filter((id) => rowGuards.some((ids) => ids.includes(id))),
          changedYears: [],
        };
      },
    };
    return { ports, writes, idMap };
  }

  const cases = (["year", "tier"] as const).flatMap((source) =>
    (["live", "archived"] as const).flatMap((state) =>
      [true, false].map((participates) => ({ source, state, participates })),
    ),
  );

  it.each(cases.map((c) => [c.source, c.state, c.participates ? "with" : "without", c] as const))(
    "a row on its %s's %s event, member %s a participation",
    async (_source, _state, _participates, c) => {
      const plan = feePlan(c.source);
      const { ports, idMap } = feeWorld(c.source, c.state, c.participates);
      const result = await runMigration(plan, "org-1", ports);
      const fees = result.tables.find((t) => t.targetTable === "fee_assignments");
      const reasons = Object.entries(fees?.notAttempted ?? {}).filter(([, n]) => (n ?? 0) > 0);
      const verdict = fees?.inserted === 1 ? "written" : (reasons[0]?.[0] ?? fees?.status);
      expect(verdict).toBe(EXPECTED[c.source][c.state]);
      // Only a written row is mapped. A withheld one (an archived tier) leaves no id-map row, so a
      // re-run after the tier is corrected in the source builds and writes it (22, #2512).
      expect({ verdict, mapped: idMap.has("fa-1") }).toEqual({ verdict, mapped: verdict === "written" });

      if (verdict === "year_closed") return;
      const { total } = await importedYearPending(
        YEAR,
        ports,
        {
          sourceTables: new Set(["fee_assignments"]),
          attributions: new Map([["fee_assignments", new Set([YEAR])]]),
          requirements: [],
        },
        plan,
      );
      const retryable =
        verdict !== "written" && NOT_ATTEMPTED_DISPOSITION[verdict as NotAttemptedReason] === "retryable";
      expect({ verdict, pending: total > 0 }).toEqual({ verdict, pending: retryable });
    },
  );
});
