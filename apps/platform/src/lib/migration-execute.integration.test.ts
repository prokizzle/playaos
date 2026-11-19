// @vitest-environment node

/**
 * The importer's event-checked writers against real Postgres (playa-0i3qp.11.5.13, #2512). Each
 * group B table (a member-keyed row that takes its camp year's or tier's event) and each group C
 * table (a child whose trigger copies its parent's event) is written through the real
 * `createRunnerPorts` with its triggers and foreign keys firing; only the source read is stubbed.
 * A row refused by a trigger, a key or an archived event must come back as a coded skip, not a
 * thrown error. Two writers on one org and the same parents must finish without a deadlock (40P01),
 * and a writer racing an event archive must end `year_closed`.
 *
 * Runs only under `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL), where a missing
 * database is a hard error rather than a skip. With a local stack up:
 *   REQUIRE_RLS_TESTS=1 DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:64322/postgres \
 *     pnpm --filter @playa-os/platform exec vitest run src/lib/migration-execute.integration.test.ts
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { MappingPlan, TableMapping, TargetTableName } from "./migration-mapping-types";
import type { RunnerPorts, SourceRow } from "./migration-runner";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));

const databaseUrl = process.env.DATABASE_URL;
const requested = !!process.env.REQUIRE_RLS_TESTS;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("REQUIRE_RLS_TESTS needs DATABASE_URL pointing at an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

const { createRunnerPorts, DELETION_GUARDED_COLUMNS } = await import("./migration-execute");
const { ORG_SOURCE_KEY } = await import("./migration-provenance");
const { runMigration: runUnseeded } = await import("./migration-runner");
const { ownedReferenceColumns } = await import("./migration-target-schema");
const { WAFW_DEFAULT_PLAN } = await import("./wafw-default-mapping");
const { KEY_TABLE_KEY, tableBindingId } = await import("./migration-key-bindings");
const { LeaseLostError } = await import("./migration-lease");
const { importedYearPending } = await import("./migration-year-pending");

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

const YEAR = 2061;
const UNDATED_YEAR = 2062;
const SOURCE = "https://synthetic-importer-source.supabase.co";

/** True when `value`, or any error or cause inside it, is a Postgres deadlock (40P01). */
function isDeadlock(value: unknown, seen = new Set<unknown>()): boolean {
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  const record = value as Record<string, unknown>;
  if (record.code === "40P01" || /deadlock detected/.test(String(record.message ?? ""))) return true;
  return Object.getOwnPropertyNames(value).some((key) => isDeadlock(record[key], seen));
}

/** Resolve once a backend other than `client`'s waits on a lock; fail inside the test timeout. */
async function waitForLockWaiter(timeoutMs = 4_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend waited on a lock");
}

/** The id-map key the default plan imports `parent` under: its synthesized codes for a discount code. */
const keyOfParent = (parent: TargetTableName): string =>
  parent === "discount_codes" ? "scholarships:discount_codes" : parent;

/** The remaps {@link table} builds, the only ones {@link seedIdentityMaps} seeds. */
const fixtureRemaps = new WeakSet<object>();

/**
 * A same-name table copying `copied`, except a reference to an imported parent: that resolves through
 * the parent's id map, as `assertOwnedReferences` requires (#2512).
 */
const table = (name: string, copied: string[], withYear: boolean): TableMapping => {
  const target = name as TargetTableName;
  const owned = ownedReferenceColumns(target);
  return {
    sourceTable: name,
    targetTable: target,
    enabled: true,
    idStrategy: { kind: "auto" },
    columns: [
      { kind: "org_id", targetColumn: "org_id" },
      ...(withYear ? [{ kind: "copy" as const, sourceColumn: "year", targetColumn: "year" }] : []),
      ...copied
        .filter((column) => !owned.has(column))
        .map((column) => ({ kind: "copy" as const, sourceColumn: column, targetColumn: column })),
    ],
    fkRemaps: copied.flatMap((column) => {
      const parent = owned.get(column);
      if (!parent) return [];
      const remap = {
        sourceColumn: column,
        targetColumn: column,
        resolveVia: "table_id" as const,
        mapKey: keyOfParent(parent),
        // A NULL reference stays NULL, as the raw copy left it; every other id is seeded.
        onUnresolved: "set_null" as const,
      };
      fixtureRemaps.add(remap);
      return [remap];
    }),
  };
};

/**
 * Record, for every id a {@link table} remap's source rows name, an id-map entry to the same target id:
 * the fixture's parents stand in for an earlier import, as the raw copy this replaces passed the id
 * through. An id that is a source row of the plan's own mapping for that key is left to the run, which
 * records it (seeding it would mark that row already imported). The writer still checks each id
 * against the org, so an id of another org or of no row is refused there, as before.
 */
async function seedIdentityMaps(p: MappingPlan, orgId: string, ports: RunnerPorts) {
  const enabled = p.tables.filter((t) => t.enabled);
  const ownIds = new Map<string, Set<string>>();
  for (const mapping of enabled) {
    const ids = (await ports.readSource(mapping.sourceTable)).map((row) => String(row.id));
    ownIds.set(mapping.idMapKey ?? mapping.sourceTable, new Set(ids));
  }
  // An org with id-map rows must have a recorded source project (`claimImportOrigin`); bind it to
  // the run's own, as a first import would.
  await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
    VALUES (${orgId}, ${ORG_SOURCE_KEY}, ${SOURCE}, ${orgId}) ON CONFLICT DO NOTHING`;
  for (const mapping of enabled) {
    const remaps = mapping.fkRemaps.filter((fk) => fixtureRemaps.has(fk) && fk.mapKey);
    if (remaps.length === 0) continue;
    const rows = await ports.readSource(mapping.sourceTable);
    for (const fk of remaps)
      for (const value of new Set(rows.map((row) => row[fk.sourceColumn]))) {
        if (typeof value !== "string" || value === "" || ownIds.get(fk.mapKey ?? "")?.has(value)) continue;
        await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
          VALUES (${orgId}, ${fk.mapKey ?? ""}, ${value}, ${value}) ON CONFLICT DO NOTHING`;
      }
  }
}

/** {@link runUnseeded} after {@link seedIdentityMaps}. */
async function runMigration(...args: Parameters<typeof runUnseeded>) {
  const [p, orgId, ports] = args;
  await seedIdentityMaps(p, orgId, ports);
  return runUnseeded(...args);
}

const plan = (tables: TableMapping[]): MappingPlan => ({
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables,
});

/** The plan columns each written table copies, and whether it carries a year. */
const MAPPINGS = {
  fee_assignments: table("fee_assignments", ["user_id", "fee_tier_id"], true),
  scholarships: table("scholarships", ["user_id", "promo_code", "discount_amount", "discount_code_id"], true),
  shelter_payer_requests: table("shelter_payer_requests", ["requester_id", "payer_id"], true),
  sap_assignments: table("sap_assignments", ["user_id"], true),
  bike_rentals: table("bike_rentals", ["member_id", "type_id", "bike_id"], true),
  shift_signups: table("shift_signups", ["shift_id", "user_id"], false),
  meeting_date_options: table("meeting_date_options", ["meeting_id", "starts_at"], false),
  meeting_rsvps: table("meeting_rsvps", ["meeting_id", "date_option_id", "user_id"], false),
  shelter_assignments: table("shelter_assignments", ["shelter_id", "user_id"], false),
  document_signatures: table("document_signatures", ["document_id", "user_id", "signer_name"], false),
} as const;

type Written = keyof typeof MAPPINGS;

/** The real ports for `orgId`, reading `sources` in place of the source project. */
function portsFor(orgId: string, sources: Partial<Record<string, SourceRow[]>>): RunnerPorts {
  const real = createRunnerPorts({ orgId, projectUrl: SOURCE, serviceRoleKey: "synthetic" });
  return { ...real, readSource: async (name) => sources[name] ?? [] };
}

function runTables(orgId: string, sources: Partial<Record<Written, SourceRow[]>>) {
  const tables = (Object.keys(sources) as Written[]).map((name) => MAPPINGS[name]);
  return runMigration(plan(tables), orgId, portsFor(orgId, sources));
}

const resultOf = (result: Awaited<ReturnType<typeof runMigration>>, name: string) =>
  result.tables.find((t) => t.targetTable === name);

/** Every row read is inserted, a conflict or a coded skip (the runner's accounting invariant). */
function expectRowsAccounted(result: Awaited<ReturnType<typeof runMigration>>) {
  for (const t of result.tables) {
    if (t.status === "error") continue;
    expect(t.read, `${t.targetTable} read`).toBe(t.inserted + (t.conflicts ?? 0) + t.skipped);
    const coded = Object.values(t.notAttempted ?? {}).reduce((sum, n) => sum + (n ?? 0), 0);
    expect(coded, `${t.targetTable} skipped rows coded`).toBe(t.skipped);
  }
}

/** One org's fixture: members, events, the camp-year mappings and every parent a child names. */
function fixture() {
  return {
    org: randomUUID(),
    m1: randomUUID(),
    m2: randomUUID(),
    /** One member per concurrent writer, so each run's signups are new rows, not conflicts. */
    racers: [randomUUID(), randomUUID(), randomUUID(), randomUUID()],
    live: randomUUID(),
    undated: randomUUID(),
    archived: randomUUID(),
    tier: randomUUID(),
    code: randomUUID(),
    bikeType: randomUUID(),
    bike: randomUUID(),
    shiftType: randomUUID(),
    shift: randomUUID(),
    shift2: randomUUID(),
    archivedShift: randomUUID(),
    meeting: randomUUID(),
    dateOption: randomUUID(),
    shelter: randomUUID(),
    document: randomUUID(),
  };
}
type Fixture = ReturnType<typeof fixture>;

async function seed(f: Fixture, name: string) {
  await sql().begin(async (tx) => {
    await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${f.org}, ${name}, ${`importer-${f.org}`})`;
    await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
      (${f.m1}, ${f.org}, ${f.m1.slice(0, 12)}, 'member', 'active'),
      (${f.m2}, ${f.org}, ${f.m2.slice(0, 12)}, 'member', 'active')`;
    for (const racer of f.racers)
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${racer}, ${f.org}, ${racer.slice(0, 12)}, 'member', 'active')`;
    await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
      (${f.live}, ${f.org}, ${`live-${f.live}`}, 'Live', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'UTC', now()),
      (${f.archived}, ${f.org}, ${`old-${f.archived}`}, 'Old', 'published', ${`${YEAR}-05-01`}, ${`${YEAR}-05-03`}, 'UTC', now())`;
    await tx`INSERT INTO public.events (id, org_id, slug, name, status)
      VALUES (${f.undated}, ${f.org}, ${`undated-${f.undated}`}, 'Undated', 'draft')`;
    await tx`INSERT INTO public.event_migration_mappings
      (org_id, source_table, source_key, target_table, status, target_event_id, source_fingerprint, owner) VALUES
      (${f.org}, 'camp_years', ${String(YEAR)}, 'events', 'mapped', ${f.live}, 'synthetic', 'lifecycle'),
      (${f.org}, 'camp_years', ${String(UNDATED_YEAR)}, 'events', 'mapped', ${f.undated}, 'synthetic', 'lifecycle')`;
    // m1 takes part in every event; m2 in none.
    await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
      (${f.org}, ${f.live}, ${f.m1}, 'confirmed'),
      (${f.org}, ${f.undated}, ${f.m1}, 'confirmed'),
      (${f.org}, ${f.archived}, ${f.m1}, 'confirmed')`;
    for (const racer of f.racers)
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${f.org}, ${f.live}, ${racer}, 'confirmed')`;
    await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
      VALUES (${f.tier}, ${f.org}, ${f.live}, 'base_dues', 'Dues', 100, ${YEAR})`;
    await tx`INSERT INTO public.discount_codes (id, org_id, code, discount_type, discount_value)
      VALUES (${f.code}, ${f.org}, ${`S-${f.code.slice(0, 8)}`}, 'fixed', 50)`;
    await tx`INSERT INTO public.bike_types (id, org_id, name) VALUES (${f.bikeType}, ${f.org}, ${`Cruiser-${f.org.slice(0, 8)}`})`; // bike_types.name is unique across orgs
    await tx`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id)
      VALUES (${f.bike}, ${f.org}, ${`B-${f.bike.slice(0, 6)}`}, ${f.bikeType})`;
    await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${f.shiftType}, ${f.org}, 'Kitchen')`;
    await tx`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, year, event_id) VALUES
      (${f.shift}, ${f.org}, ${f.shiftType}, ${`${YEAR}-08-26`}, ${YEAR}, ${f.live}),
      (${f.shift2}, ${f.org}, ${f.shiftType}, ${`${YEAR}-08-27`}, ${YEAR}, ${f.live}),
      (${f.archivedShift}, ${f.org}, ${f.shiftType}, ${`${YEAR}-05-02`}, ${YEAR}, ${f.archived})`;
    await tx`INSERT INTO public.meetings (id, org_id, title, event_id) VALUES (${f.meeting}, ${f.org}, 'Planning', ${f.live})`;
    await tx`INSERT INTO public.meeting_date_options (id, org_id, meeting_id, starts_at)
      VALUES (${f.dateOption}, ${f.org}, ${f.meeting}, ${`${YEAR}-07-01T18:00:00Z`})`;
    await tx`INSERT INTO public.shelters (id, org_id, shelter_type, event_id) VALUES (${f.shelter}, ${f.org}, 'tent', ${f.live})`;
    await tx`INSERT INTO public.documents (id, org_id, event_id, name, document_type, year, is_active, published_at)
      VALUES (${f.document}, ${f.org}, ${f.live}, 'Waiver', 'waiver', ${YEAR}, true, now())`;
    // Archived last: the participation and the shift above were written while it was live.
    await tx`UPDATE public.events SET status = 'archived' WHERE id = ${f.archived}`;
  });
}

/** Child tables first, so every org-scoped key is gone before its parent. */
const CLEANUP_TABLES = [
  "document_signatures",
  "shelter_assignments",
  "meeting_rsvps",
  "meeting_date_options",
  "shift_signups",
  "bike_rentals",
  "sap_assignments",
  "shelter_payer_requests",
  "scholarships",
  "discount_code_events",
  "fee_assignments",
  "documents",
  "shelters",
  "meetings",
  "shifts",
  "shift_types",
  "bike_inventory",
  "bike_types",
  "discount_codes",
  "fee_tiers",
  "event_participations",
  "event_migration_mappings",
  "migration_id_map",
  "events",
  "profiles",
] as const;

async function cleanup(orgId: string) {
  await sql().begin(async (tx) => {
    for (const name of CLEANUP_TABLES) await tx`DELETE FROM ${tx(`public.${name}`)} WHERE org_id = ${orgId}`;
    await tx`DELETE FROM public.organizations WHERE id = ${orgId}`;
  });
}

async function countRows(name: string, orgId: string): Promise<number> {
  const [row] = await sql()<
    { n: number }[]
  >`SELECT count(*)::int AS n FROM ${sql()(`public.${name}`)} WHERE org_id = ${orgId}`;
  return row?.n ?? 0;
}

describe.skipIf(!client)("importer writers against real Postgres (#2512)", () => {
  const f = fixture();

  beforeAll(async () => {
    await seed(f, "Importer writers");
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  it("writes one valid row through every group B and group C writer, with its triggers and keys", async () => {
    const result = await runTables(f.org, {
      fee_assignments: [{ id: randomUUID(), year: YEAR, user_id: f.m1, fee_tier_id: f.tier }],
      scholarships: [
        {
          id: randomUUID(),
          year: YEAR,
          user_id: f.m1,
          promo_code: "SCHOL",
          discount_amount: 50,
          discount_code_id: f.code,
        },
      ],
      shelter_payer_requests: [{ id: randomUUID(), year: YEAR, requester_id: f.m1, payer_id: f.m2 }],
      sap_assignments: [{ id: randomUUID(), year: YEAR, user_id: f.m1 }],
      bike_rentals: [{ id: randomUUID(), year: YEAR, member_id: f.m1, type_id: f.bikeType, bike_id: f.bike }],
      shift_signups: [{ id: randomUUID(), shift_id: f.shift, user_id: f.m1 }],
      meeting_date_options: [{ id: randomUUID(), meeting_id: f.meeting, starts_at: `${YEAR}-07-02T18:00:00Z` }],
      meeting_rsvps: [{ id: randomUUID(), meeting_id: f.meeting, date_option_id: f.dateOption, user_id: f.m1 }],
      shelter_assignments: [{ id: randomUUID(), shelter_id: f.shelter, user_id: f.m1 }],
      document_signatures: [{ id: randomUUID(), document_id: f.document, user_id: f.m1, signer_name: "Signer" }],
    });

    for (const name of Object.keys(MAPPINGS)) {
      expect(resultOf(result, name), JSON.stringify(resultOf(result, name))).toMatchObject({
        status: "done",
        inserted: 1,
        skipped: 0,
      });
    }
    // Every written row carries the live event: set by the importer (group B) or copied by the trigger (C).
    for (const name of Object.keys(MAPPINGS)) {
      const rows = await sql()<{ event_id: string | null }[]>`
        SELECT event_id FROM ${sql()(`public.${name}`)} WHERE org_id = ${f.org}`;
      // meeting_date_options also holds the seeded option the RSVP names.
      expect(rows.length, name).toBeGreaterThan(0);
      expect(
        rows.map((r) => r.event_id),
        name,
      ).toEqual(rows.map(() => f.live));
    }
    // The scholarship's (org, event, code) key: the writer linked the pair before the insert.
    expect(await countRows("discount_code_events", f.org)).toBe(1);
  });

  it("codes a bike rental in a year whose event has no dates as event_undated, not an error", async () => {
    const before = await countRows("bike_rentals", f.org);
    const result = await runTables(f.org, {
      bike_rentals: [{ id: randomUUID(), year: UNDATED_YEAR, member_id: f.m1, type_id: f.bikeType, bike_id: f.bike }],
    });

    expect(resultOf(result, "bike_rentals")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      notAttempted: { event_undated: 1 },
    });
    expect(await countRows("bike_rentals", f.org)).toBe(before);
  });

  it("codes a child under an archived parent event as year_closed, with or without a participation", async () => {
    const before = await countRows("shift_signups", f.org);
    const result = await runTables(f.org, {
      shift_signups: [
        // m1 takes part in the archived event: the writer finds it archived under its lock.
        { id: randomUUID(), shift_id: f.archivedShift, user_id: f.m1 },
        // m2 does not: refused before the writer, and final because the event is archived.
        { id: randomUUID(), shift_id: f.archivedShift, user_id: f.m2 },
      ],
    });

    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "done",
      inserted: 0,
      notAttempted: { year_closed: 2 },
    });
    expect(await countRows("shift_signups", f.org)).toBe(before);
  });

  it("codes a child with no participation under a live parent as retryable", async () => {
    const result = await runTables(f.org, {
      shift_signups: [{ id: randomUUID(), shift_id: f.shift2, user_id: f.m2 }],
    });

    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      notAttempted: { no_participation: 1 },
    });
  });

  // 22 (#2512): a parent or member outside the org is left out and coded, so the rest of the batch
  // writes. Retryable: finalize counts the unmapped child as pending (migration-year-pending.ts).
  it("codes a child whose parent is not in the org as parent_missing and writes the batch's valid rows", async () => {
    const before = await countRows("shift_signups", f.org);
    const result = await runTables(f.org, {
      shift_signups: [
        { id: randomUUID(), shift_id: randomUUID(), user_id: f.m1 },
        { id: randomUUID(), shift_id: f.shift2, user_id: f.m1 },
      ],
    });

    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "incomplete",
      read: 2,
      inserted: 1,
      skipped: 1,
      notAttempted: { parent_missing: 1 },
      warnings: [
        "1 shift_signups row(s) were not imported: their shift is not in this organization. Restore the shift or correct its mapping, then re-run shift_signups.",
      ],
    });
    expect(await countRows("shift_signups", f.org)).toBe(before + 1);
    expectRowsAccounted(result);
  });

  it("codes a fee assignment whose member is not in the org as parent_missing and writes the valid one", async () => {
    const before = await countRows("fee_assignments", f.org);
    const result = await runTables(f.org, {
      fee_assignments: [
        { id: randomUUID(), year: YEAR, user_id: randomUUID(), fee_tier_id: f.tier },
        // A member with no fee assignment yet, so the valid row is new, not a conflict.
        { id: randomUUID(), year: YEAR, user_id: f.racers[0], fee_tier_id: f.tier },
      ],
    });

    expect(resultOf(result, "fee_assignments")).toMatchObject({
      status: "incomplete",
      read: 2,
      inserted: 1,
      skipped: 1,
      notAttempted: { parent_missing: 1 },
    });
    expect(resultOf(result, "fee_assignments")?.warnings).toContain(
      "1 fee_assignments row(s) were not imported: their member is not in this organization. Restore the member or correct its mapping, then re-run fee_assignments.",
    );
    expect(await countRows("fee_assignments", f.org)).toBe(before + 1);
    expectRowsAccounted(result);
  });

  // Copilot r4557906061: a participation the org does not have is absent from the signature
  // participation read, so its row must be left out, not reach the trigger's owner check.
  it("codes a signature whose participation is missing, another org's, or not its signer's or document's as parent_missing", async () => {
    const other = fixture();
    await seed(other, "Other org");
    try {
      const participationOf = async (orgId: string, profileId: string, eventId: string) => {
        const [row] = await sql()<{ id: string }[]>`SELECT id FROM public.event_participations
          WHERE org_id = ${orgId} AND profile_id = ${profileId} AND event_id = ${eventId}`;
        return String(row?.id);
      };
      const own = await participationOf(f.org, f.racers[1], f.live);
      const second = await participationOf(f.org, f.racers[2], f.live);
      const foreign = await participationOf(other.org, other.m1, other.live);
      // A document of another event: the trigger refuses a participation signature on it.
      const undatedDocument = randomUUID();
      await sql()`INSERT INTO public.documents (id, org_id, event_id, name, document_type, year, is_active, published_at)
        VALUES (${undatedDocument}, ${f.org}, ${f.undated}, 'Other waiver', 'waiver', ${UNDATED_YEAR}, true, now())`;
      const before = await countRows("document_signatures", f.org);
      const signature = (participationId: string, userId: string, documentId = f.document) => ({
        id: randomUUID(),
        document_id: documentId,
        user_id: userId,
        participation_id: participationId,
        signer_name: "Signer",
      });
      const result = await runMigration(
        plan([table("document_signatures", ["document_id", "user_id", "participation_id", "signer_name"], false)]),
        f.org,
        portsFor(f.org, {
          document_signatures: [
            signature(own, f.racers[1]),
            signature(randomUUID(), f.racers[2]),
            signature(foreign, f.racers[3]),
            // The trigger's other refusals: a signer not the participation's member, and a document of
            // another event than its owner's.
            signature(second, f.racers[3]),
            signature(second, f.racers[2], undatedDocument),
          ],
        }),
      );

      expect(resultOf(result, "document_signatures")).toMatchObject({
        status: "incomplete",
        read: 5,
        inserted: 1,
        skipped: 4,
        notAttempted: { parent_missing: 4 },
      });
      expect(resultOf(result, "document_signatures")?.warnings).toEqual(
        expect.arrayContaining([
          "2 document_signatures row(s) were not imported: their participation is not in this organization. Restore the participation or correct its mapping, then re-run document_signatures.",
          expect.stringContaining("1 document_signatures row(s) were not imported: their participation for its signer"),
          expect.stringContaining(
            "1 document_signatures row(s) were not imported: their document for its owner's event",
          ),
        ]),
      );
      expect(await countRows("document_signatures", f.org)).toBe(before + 1);
      expectRowsAccounted(result);
    } finally {
      await cleanup(other.org);
    }
  });

  // 22 (#2512) sweep: every other foreign key a writer's insert checks, with a valid row beside the bad.
  it("codes rows naming a bike, bike type, waiver, date option or discount code the org lacks", async () => {
    const otherMeeting = randomUUID();
    const otherOption = randomUUID();
    // A date option of another meeting in the same event: the RSVP trigger refuses it too.
    const siblingMeeting = randomUUID();
    const siblingOption = randomUUID();
    await sql()`INSERT INTO public.meetings (id, org_id, title, event_id)
      VALUES (${siblingMeeting}, ${f.org}, 'Same year', ${f.live})`;
    await sql()`INSERT INTO public.meeting_date_options (id, org_id, meeting_id, starts_at)
      VALUES (${siblingOption}, ${f.org}, ${siblingMeeting}, ${`${YEAR}-07-03T18:00:00Z`})`;
    await sql()`INSERT INTO public.meetings (id, org_id, title, event_id)
      VALUES (${otherMeeting}, ${f.org}, 'Other year', ${f.undated})`;
    await sql()`INSERT INTO public.meeting_date_options (id, org_id, meeting_id, starts_at)
      VALUES (${otherOption}, ${f.org}, ${otherMeeting}, ${`${UNDATED_YEAR}-07-01T18:00:00Z`})`;
    const [valid, a, b, c] = [f.racers[1], f.racers[2], f.racers[3], f.m1];
    const rental = (memberId: string, extra: Record<string, unknown>) => ({
      id: randomUUID(),
      year: YEAR,
      member_id: memberId,
      type_id: f.bikeType,
      ...extra,
    });
    const rsvp = (userId: string, dateOptionId: string) => ({
      id: randomUUID(),
      meeting_id: f.meeting,
      date_option_id: dateOptionId,
      user_id: userId,
    });
    const scholarship = (userId: string, codeId: string) => ({
      id: randomUUID(),
      year: YEAR,
      user_id: userId,
      promo_code: "SCHOL",
      discount_amount: 50,
      discount_code_id: codeId,
    });
    const result = await runMigration(
      plan([
        table("bike_rentals", ["member_id", "type_id", "bike_id", "waiver_document_id"], true),
        MAPPINGS.meeting_rsvps,
        MAPPINGS.scholarships,
      ]),
      f.org,
      portsFor(f.org, {
        bike_rentals: [
          rental(valid, {}),
          rental(a, { type_id: randomUUID() }),
          rental(b, { bike_id: randomUUID() }),
          rental(c, { waiver_document_id: randomUUID() }),
        ],
        meeting_rsvps: [
          rsvp(valid, f.dateOption),
          rsvp(a, randomUUID()),
          rsvp(b, otherOption),
          rsvp(f.racers[0], siblingOption),
        ],
        scholarships: [scholarship(valid, f.code), scholarship(a, randomUUID())],
      }),
    );

    const expected = {
      bike_rentals: { read: 4, missing: 3, nouns: ["bike type", "bike", "waiver document"] },
      meeting_rsvps: { read: 4, missing: 3, nouns: ["date option", "date option for its meeting"] },
      scholarships: { read: 2, missing: 1, nouns: ["discount code"] },
    };
    for (const [name, { read, missing, nouns }] of Object.entries(expected)) {
      const t = resultOf(result, name);
      expect(t, JSON.stringify(t)).toMatchObject({
        status: "incomplete",
        read,
        inserted: 1,
        skipped: missing,
        notAttempted: { parent_missing: missing },
      });
      for (const noun of nouns)
        expect((t?.warnings ?? []).some((w) => w.includes(`their ${noun} is not in this organization`))).toBe(true);
    }
    expectRowsAccounted(result);
  });

  /** A member of the live event with an account deletion on record, for `fn`; the deletion is removed after. */
  async function withDeletingMember(fn: (leaving: string) => Promise<void>) {
    const leaving = randomUUID();
    const leavingUser = randomUUID();
    // Matched by `profile_ids`, which the guard also reads, so the profile needs no auth user.
    await sql()`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
      VALUES (${leaving}, ${f.org}, ${leaving.slice(0, 12)}, 'member', 'active')`;
    await sql()`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
      VALUES (${f.org}, ${f.live}, ${leaving}, 'confirmed')`;
    await sql()`INSERT INTO public.account_deletions (supabase_user_id, profile_ids, status)
      VALUES (${leavingUser}, ${sql().array([leaving])}::uuid[], 'pending')`;
    try {
      await fn(leaving);
    } finally {
      await sql()`DELETE FROM public.account_deletions WHERE supabase_user_id = ${leavingUser}`;
    }
  }

  // The writer's guarded-subject map is the live trigger set, not a list kept by hand.
  it("guards the subject columns the guard_deleting_account triggers name, and no others", async () => {
    const rows = await sql()<{ tbl: string; args: string }[]>`
      SELECT t.tgrelid::regclass::text AS tbl, encode(t.tgargs, 'escape') AS args
      FROM pg_trigger t JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE p.proname = 'guard_deleting_account' AND t.tgrelid::regclass::text = ANY (${sql().array(Object.keys(MAPPINGS))})`;
    const live: Record<string, string[]> = {};
    for (const { tbl, args } of rows) live[tbl] = [...(live[tbl] ?? []), args.split("\\000")[0] ?? ""];
    for (const name of Object.keys(MAPPINGS))
      expect(DELETION_GUARDED_COLUMNS[name as Written] ?? [], name).toEqual((live[name] ?? []).sort());
  });

  // guard_deleting_account refuses a new row for a member whose account deletion is on record.
  it("codes a row whose member's account deletion is pending as parent_missing and writes the valid one", async () => {
    await withDeletingMember(async (leaving) => {
      const before = await countRows("sap_assignments", f.org);
      const result = await runTables(f.org, {
        sap_assignments: [
          { id: randomUUID(), year: YEAR, user_id: leaving },
          { id: randomUUID(), year: YEAR, user_id: f.racers[1] },
        ],
      });

      expect(resultOf(result, "sap_assignments")).toMatchObject({
        status: "incomplete",
        read: 2,
        inserted: 1,
        skipped: 1,
        notAttempted: { parent_missing: 1 },
        warnings: [
          "1 sap_assignments row(s) were not imported: their member's account deletion is pending. Re-run sap_assignments once the deletion is resolved.",
        ],
      });
      expect(await countRows("sap_assignments", f.org)).toBe(before + 1);
      expectRowsAccounted(result);
    });
  });

  // Copilot r4558224904: the trigger fills a participation signature's signer, so that signer is the subject.
  it("codes a signature whose participation's member is pending deletion, with no user_id given", async () => {
    await withDeletingMember(async (leaving) => {
      const participationOf = async (profileId: string) => {
        const [row] = await sql()<{ id: string }[]>`SELECT id FROM public.event_participations
          WHERE org_id = ${f.org} AND profile_id = ${profileId} AND event_id = ${f.live}`;
        return String(row?.id);
      };
      const before = await countRows("document_signatures", f.org);
      const result = await runMigration(
        plan([table("document_signatures", ["document_id", "user_id", "participation_id", "signer_name"], false)]),
        f.org,
        portsFor(f.org, {
          document_signatures: [
            {
              id: randomUUID(),
              document_id: f.document,
              participation_id: await participationOf(leaving),
              signer_name: "L",
            },
            {
              id: randomUUID(),
              document_id: f.document,
              participation_id: await participationOf(f.racers[3]),
              signer_name: "V",
            },
          ],
        }),
      );

      expect(resultOf(result, "document_signatures")).toMatchObject({
        status: "incomplete",
        read: 2,
        inserted: 1,
        skipped: 1,
        notAttempted: { parent_missing: 1 },
      });
      expect(await countRows("document_signatures", f.org)).toBe(before + 1);
      expectRowsAccounted(result);
    });
  });

  // Copilot r4558224904: attribution columns are not guarded, so a deleting admin there withholds nothing.
  it("writes rows whose only deleting profile is in an unguarded column", async () => {
    await withDeletingMember(async (leaving) => {
      const shift3 = randomUUID();
      await sql()`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, year, event_id)
        VALUES (${shift3}, ${f.org}, ${f.shiftType}, ${`${YEAR}-08-28`}, ${YEAR}, ${f.live})`;
      const result = await runMigration(
        plan([
          table("fee_assignments", ["user_id", "fee_tier_id", "assigned_by"], true),
          table("bike_rentals", ["member_id", "type_id", "checked_out_by", "returned_to"], true),
          table("shift_signups", ["shift_id", "user_id", "signed_up_by_user_id"], false),
          table("shelters", ["shelter_type", "owner_user_id", "rv_dues_payer_user_id"], true),
          MAPPINGS.shelter_payer_requests,
        ]),
        f.org,
        portsFor(f.org, {
          fee_assignments: [
            { id: randomUUID(), year: YEAR, user_id: f.racers[1], fee_tier_id: f.tier, assigned_by: leaving },
          ],
          bike_rentals: [
            {
              id: randomUUID(),
              year: YEAR,
              member_id: f.racers[2],
              type_id: f.bikeType,
              checked_out_by: leaving,
              returned_to: leaving,
            },
          ],
          shift_signups: [{ id: randomUUID(), shift_id: shift3, user_id: f.racers[2], signed_up_by_user_id: leaving }],
          // No guard on these tables at all.
          shelters: [
            {
              id: randomUUID(),
              year: YEAR,
              shelter_type: "tent",
              owner_user_id: f.racers[3],
              rv_dues_payer_user_id: leaving,
            },
          ],
          shelter_payer_requests: [{ id: randomUUID(), year: YEAR, requester_id: leaving, payer_id: f.m2 }],
        }),
      );

      for (const name of ["fee_assignments", "bike_rentals", "shift_signups", "shelters", "shelter_payer_requests"])
        expect(resultOf(result, name), JSON.stringify(resultOf(result, name))).toMatchObject({
          status: "done",
          inserted: 1,
          skipped: 0,
        });
      expectRowsAccounted(result);
    });
  });

  it("names the SQLSTATE and constraint of a database error, never the query params", async () => {
    // A payer request to oneself: shelter_payer_requests_distinct_members, which no writer pre-check reads.
    const result = await runTables(f.org, {
      shelter_payer_requests: [{ id: randomUUID(), year: YEAR, requester_id: f.m1, payer_id: f.m1 }],
    });

    const error = resultOf(result, "shelter_payer_requests")?.error ?? "";
    expect(resultOf(result, "shelter_payer_requests")?.status).toBe("error");
    expect(error).toContain("SQLSTATE 23514");
    expect(error).toContain("constraint shelter_payer_requests_distinct_members");
    expect(error).not.toContain("params");
    expect(error).not.toContain(f.m1);
  });
});

describe.skipIf(!client)("importer writer lock order against real Postgres (#2512)", () => {
  const f = fixture();

  beforeAll(async () => {
    await seed(f, "Importer locks");
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  it("finishes two writers on one org and the same parents without a deadlock", async () => {
    // Opposite parent orders, so a writer that locked parents in source order would cross the other.
    const signups = (member: string, shifts: string[]) =>
      shifts.map((shift) => ({ id: randomUUID(), shift_id: shift, user_id: member }));
    const runs = await Promise.allSettled(
      f.racers.map((member, i) =>
        runTables(f.org, {
          shift_signups: signups(member, i % 2 === 0 ? [f.shift, f.shift2] : [f.shift2, f.shift]),
          fee_assignments: [{ id: randomUUID(), year: YEAR, user_id: member, fee_tier_id: f.tier }],
        }),
      ),
    );

    for (const run of runs) {
      expect(isDeadlock(run.status === "rejected" ? run.reason : run.value)).toBe(false);
      expect(run.status).toBe("fulfilled");
      if (run.status !== "fulfilled") continue;
      expect(resultOf(run.value, "shift_signups")).toMatchObject({ status: "done", inserted: 2 });
      expect(resultOf(run.value, "fee_assignments")).toMatchObject({ status: "done", inserted: 1 });
    }
    expect(await countRows("shift_signups", f.org)).toBe(8);
  });

  it("ends a writer racing an event archive as year_closed", async () => {
    const before = await countRows("shift_signups", f.org);
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    // The archive holds the event row until the writer is queued behind it, then commits.
    const archive = sql().begin(async (tx) => {
      await tx`UPDATE public.events SET status = 'archived' WHERE id = ${f.live}`;
      await held;
    });
    const write = runTables(f.org, { shift_signups: [{ id: randomUUID(), shift_id: f.shift, user_id: f.m1 }] });
    await waitForLockWaiter();
    release();
    await archive;
    const result = await write;

    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "done",
      inserted: 0,
      notAttempted: { year_closed: 1 },
    });
    expect(await countRows("shift_signups", f.org)).toBe(before);
  });
});

describe.skipIf(!client)("finalize's pending count against an archived parent event (#2512)", () => {
  const f = fixture();
  const srcLive = randomUUID();
  const srcOld = randomUUID();
  const srcLater = randomUUID();
  const secondary = randomUUID();
  const later = randomUUID();

  const shifts = table("shifts", ["shift_type_id", "shift_date"], true);
  const signupBase = table("shift_signups", ["user_id"], false);
  const signups: TableMapping = {
    ...signupBase,
    fkRemaps: [
      ...signupBase.fkRemaps,
      {
        sourceColumn: "shift_id",
        targetColumn: "shift_id",
        resolveVia: "table_id",
        mapKey: "shifts",
        onUnresolved: "skip_row",
      },
    ],
  };
  const pendingPlan = plan([shifts, signups]);
  const sources = (signupRows: SourceRow[]) => ({
    shifts: [srcLive, srcOld, srcLater].map((id) => ({
      id,
      year: YEAR,
      shift_type_id: f.shiftType,
      shift_date: `${YEAR}-08-26`,
    })),
    shift_signups: signupRows,
  });
  const run = (signupRows: SourceRow[]) => runMigration(pendingPlan, f.org, portsFor(f.org, sources(signupRows)));
  const pendingNow = (signupRows: SourceRow[]) =>
    importedYearPending(
      YEAR,
      portsFor(f.org, sources(signupRows)),
      { sourceTables: new Set(["shifts", "shift_signups"]), attributions: new Map(), requirements: [] },
      pendingPlan,
    );
  const setStatus = (eventId: string, status: string) =>
    sql().begin(async (tx) => {
      // An archived event cannot be reopened through the app; the test reopens it to prove the recompute.
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`UPDATE public.events SET status = ${status} WHERE id = ${eventId}`;
    });

  // su1: live shift. su2: secondary event, no participation (the runner's hold). su3: secondary event,
  // with a participation (the writer refuses it under lock). The secondary event is no camp year's.
  const su1 = { id: randomUUID(), shift_id: srcLive, user_id: f.m1 };
  const su2 = { id: randomUUID(), shift_id: srcOld, user_id: f.m2 };
  const su3 = { id: randomUUID(), shift_id: srcOld, user_id: f.racers[0] };

  beforeAll(async () => {
    await seed(f, "Importer finalize");
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${secondary}, ${f.org}, ${`side-${secondary}`}, 'Side', 'published', ${`${YEAR}-06-01`}, ${`${YEAR}-06-03`}, 'UTC', now()),
        (${later}, ${f.org}, ${`later-${later}`}, 'Later', 'published', ${`${YEAR}-07-01`}, ${`${YEAR}-07-03`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${f.org}, ${secondary}, ${f.racers[0]}, 'confirmed')`;
    });
    // The shifts are imported (id map and source project recorded), then two are re-pointed to an
    // event no camp year targets, as an admin can, and one of those events is archived.
    const imported = await runMigration(plan([shifts]), f.org, portsFor(f.org, sources([])));
    expect(resultOf(imported, "shifts")).toMatchObject({ status: "done", inserted: 3 });
    for (const [source, eventId] of [
      [srcOld, secondary],
      [srcLater, later],
    ] as const)
      await sql()`UPDATE public.shifts SET event_id = ${eventId} WHERE org_id = ${f.org} AND id = (
        SELECT target_id FROM public.migration_id_map
        WHERE org_id = ${f.org} AND source_table = 'shifts' AND source_uuid = ${source})`;
    await sql()`UPDATE public.events SET status = 'archived' WHERE id = ${secondary}`;
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  it("ends the run done, excludes both archived-parent children from pending, and counts them again once the event is live", async () => {
    const result = await run([su1, su2, su3]);
    expect(resultOf(result, "shift_signups")).toMatchObject({
      status: "done",
      inserted: 1,
      skipped: 2,
      notAttempted: { year_closed: 2 },
    });

    const pending = await pendingNow([su1, su2, su3]);
    expect(pending.total).toBe(0);
    expect(pending.excluded).toEqual([
      {
        sourceTable: "shift_signups",
        targetTable: "shift_signups",
        parent: "shift",
        reason: "parent_event_archived",
        count: 2,
        sampleIds: [su2.id, su3.id].sort(),
      },
    ]);

    await setStatus(secondary, "published");
    try {
      const reopened = await pendingNow([su1, su2, su3]);
      expect(reopened.excluded).toEqual([]);
      expect(reopened.total).toBe(2);
    } finally {
      await setStatus(secondary, "archived");
    }
  });

  it("excludes a child coded no_participation on a first run once its parent's event is archived", async () => {
    const su4 = { id: randomUUID(), shift_id: srcLater, user_id: f.m2 };
    const first = await run([su4]);
    expect(resultOf(first, "shift_signups")).toMatchObject({
      status: "incomplete",
      notAttempted: { no_participation: 1 },
    });
    expect((await pendingNow([su4])).total).toBe(1);

    await sql()`UPDATE public.events SET status = 'archived' WHERE id = ${later}`;

    const after = await pendingNow([su4]);
    expect(after.total).toBe(0);
    expect(after.excluded).toMatchObject([{ targetTable: "shift_signups", count: 1, sampleIds: [su4.id] }]);
  });
});

describe.skipIf(!client)("finalize against a signature's archived application or participation event (#2512)", () => {
  // The WAFW plan maps only a signature's document_id, and its documents are annual, so it cannot
  // reach this: the plan here is a custom one that also remaps application_id and participation_id.
  const f = fixture();
  const annualDoc = randomUUID();
  const oldApp = randomUUID();
  const liveApp = randomUUID();
  const src = { doc: randomUUID(), oldApp: randomUUID(), liveApp: randomUUID(), oldPart: randomUUID() };
  const ref = (column: string, mapKey: string) => ({
    sourceColumn: column,
    targetColumn: column,
    resolveVia: "table_id" as const,
    mapKey,
    onUnresolved: "set_null" as const,
  });
  const signatureBase = table("document_signatures", ["user_id", "signer_name"], false);
  const signatures: TableMapping = {
    ...signatureBase,
    fkRemaps: [
      ...signatureBase.fkRemaps,
      ref("document_id", "documents"),
      ref("application_id", "applications"),
      ref("participation_id", "event_participations"),
    ],
  };
  const signaturePlan = plan([signatures]);
  // byApp: an event-less document and an application in the archived event. byPart: the same, through
  // m1's participation in the archived event. valid: an application in the live event.
  const byApp = { id: randomUUID(), document_id: src.doc, application_id: src.oldApp, user_id: f.m2, signer_name: "A" };
  const byPart = {
    id: randomUUID(),
    document_id: src.doc,
    participation_id: src.oldPart,
    user_id: f.m1,
    signer_name: "P",
  };
  const valid = {
    id: randomUUID(),
    document_id: src.doc,
    application_id: src.liveApp,
    user_id: f.m1,
    signer_name: "V",
  };
  const rows = [byApp, byPart, valid];
  const pendingNow = () =>
    importedYearPending(
      YEAR,
      portsFor(f.org, { document_signatures: rows }),
      { sourceTables: new Set(["document_signatures"]), attributions: new Map(), requirements: [] },
      signaturePlan,
    );
  const setArchived = (status: string) =>
    sql().begin(async (tx) => {
      // An archived event cannot be reopened through the app; the test reopens it to prove the recompute.
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`UPDATE public.events SET status = ${status} WHERE id = ${f.archived}`;
    });

  beforeAll(async () => {
    await seed(f, "Importer signature owners");
    // A first run records the source project, so the parents' id-map rows below are this import's.
    await runMigration(signaturePlan, f.org, portsFor(f.org, { document_signatures: [] }));
    await sql().begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`INSERT INTO public.documents (id, org_id, event_id, name, document_type, year, is_active, published_at)
        VALUES (${annualDoc}, ${f.org}, NULL, 'Reusable waiver', 'waiver', ${YEAR}, true, now())`;
      await tx`INSERT INTO public.applications (id, org_id, event_id, year, user_id, status) VALUES
        (${oldApp}, ${f.org}, ${f.archived}, ${YEAR}, ${f.m2}, 'approved'),
        (${liveApp}, ${f.org}, ${f.live}, ${YEAR}, ${f.m1}, 'approved')`;
      const [part] = await tx<{ id: string }[]>`SELECT id FROM public.event_participations
        WHERE org_id = ${f.org} AND event_id = ${f.archived} AND profile_id = ${f.m1}`;
      await tx`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id) VALUES
        (${f.org}, 'documents', ${src.doc}, ${annualDoc}),
        (${f.org}, 'applications', ${src.oldApp}, ${oldApp}),
        (${f.org}, 'applications', ${src.liveApp}, ${liveApp}),
        (${f.org}, 'event_participations', ${src.oldPart}, ${part?.id ?? null})`;
    });
  });

  afterAll(async () => {
    await sql()`DELETE FROM public.applications WHERE org_id = ${f.org}`;
    await cleanup(f.org);
  });

  it("ends the run done, excludes both from pending, and counts them again once the event is live", async () => {
    const result = await runMigration(signaturePlan, f.org, portsFor(f.org, { document_signatures: rows }));
    expect(resultOf(result, "document_signatures")).toMatchObject({
      status: "done",
      inserted: 1,
      skipped: 2,
      notAttempted: { year_closed: 2 },
    });
    expectRowsAccounted(result);
    expect(await countRows("document_signatures", f.org)).toBe(1);

    const pending = await pendingNow();
    expect(pending.total).toBe(0);
    expect(pending.excluded).toEqual([
      {
        sourceTable: "document_signatures",
        targetTable: "document_signatures",
        parent: "document, application or participation",
        reason: "parent_event_archived",
        count: 2,
        sampleIds: [byApp.id, byPart.id].sort(),
      },
    ]);

    await setArchived("published");
    try {
      const reopened = await pendingNow();
      expect(reopened.excluded).toEqual([]);
      expect(reopened.total).toBe(2);
    } finally {
      await setArchived("archived");
    }
  });
});

describe.skipIf(!client)("a fee assignment whose fee tier belongs to an archived event (#2512)", () => {
  // Characterization (22, #2512): refused under lock, coded event_archived (retryable), the table left
  // incomplete, and finalize counts the row pending. A waiver is playa-0i3qp.11.118, not this.
  const f = fixture();
  const oldTier = randomUUID();
  const onOldTier = { id: randomUUID(), year: YEAR, user_id: f.m1, fee_tier_id: oldTier };
  const onLiveTier = { id: randomUUID(), year: YEAR, user_id: f.m1, fee_tier_id: f.tier };

  beforeAll(async () => {
    await seed(f, "Importer archived tier");
    await sql().begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${oldTier}, ${f.org}, ${f.archived}, 'base_dues', 'Old dues', 90, ${YEAR})`;
    });
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  it("refuses it under lock as event_archived, leaves the table incomplete, and finalize counts it", async () => {
    const result = await runTables(f.org, { fee_assignments: [onOldTier, onLiveTier] });
    expect(resultOf(result, "fee_assignments")).toMatchObject({
      status: "incomplete",
      inserted: 1,
      skipped: 1,
      notAttempted: { event_archived: 1 },
    });
    expect(resultOf(result, "fee_assignments")?.warnings).toContain(
      "Fee assignments were not imported (1 row(s)): their fee tier belongs to an archived event, which is read-only. Correct the tier in the source, then re-run fee_assignments.",
    );
    expectRowsAccounted(result);

    const pending = await importedYearPending(
      YEAR,
      portsFor(f.org, { fee_assignments: [onOldTier, onLiveTier] }),
      {
        sourceTables: new Set(["fee_assignments"]),
        attributions: new Map([["fee_assignments", new Set([YEAR])]]),
        requirements: [],
      },
      plan([MAPPINGS.fee_assignments]),
    );
    expect(pending.excluded).toEqual([]);
    expect(pending.total).toBe(1);
    expect(pending.pending.flatMap((t) => t.sampleIds)).toEqual([onOldTier.id]);
  });
  // Copilot 4559528366: m2 takes part in no event, so the participation check keeps the row annual.
  // Annual must not drop the tier's event from the write's check, or the row lands in the open year.
  it("withholds a non-participating member's assignment on that tier too, not annual", async () => {
    const annual = { id: randomUUID(), year: YEAR, user_id: f.m2, fee_tier_id: oldTier };
    const result = await runTables(f.org, { fee_assignments: [annual] });
    expect(resultOf(result, "fee_assignments")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      skipped: 1,
      notAttempted: { event_archived: 1 },
    });
    expectRowsAccounted(result);
    const [row] = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.fee_assignments WHERE org_id = ${f.org} AND user_id = ${f.m2}`;
    expect(row?.n).toBe(0);
  });
});

// 22 (#2512 F1): prepare reads participations outside the write transaction. A participation
// created between prepare and the write must not leave a money row annual for good.
describe.skipIf(!client)("a participation created while the import runs (#2512 F1)", () => {
  const f = fixture();

  beforeAll(async () => {
    await seed(f, "Importer participation race");
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  it("withholds the row prepared annual, codes it retryable with no id map, and the re-run writes it with its event", async () => {
    const source = { id: randomUUID(), year: YEAR, user_id: f.m2, promo_code: "LATE", discount_amount: 25 };
    const real = portsFor(f.org, { scholarships: [source] });
    const write = real.writeYearEventRows;
    if (!write) throw new Error("the real ports have an event-checked writer");
    // Prepare has already found no participation for m2 and made the row annual; insert one now.
    const racing: RunnerPorts = {
      ...real,
      writeYearEventRows: async (...args) => {
        await sql()`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
          VALUES (${f.org}, ${f.live}, ${f.m2}, 'confirmed')`;
        return write(...args);
      },
    };

    const first = await runMigration(plan([MAPPINGS.scholarships]), f.org, racing);

    expect(resultOf(first, "scholarships")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      skipped: 1,
      notAttempted: { participation_arrived: 1 },
    });
    expectRowsAccounted(first);
    expect(await countRows("scholarships", f.org)).toBe(0);
    const [mapped] = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.migration_id_map
      WHERE org_id = ${f.org} AND source_table = 'scholarships' AND source_uuid = ${source.id}`;
    expect(mapped?.n).toBe(0);

    const second = await runTables(f.org, { scholarships: [source] });

    expect(resultOf(second, "scholarships")).toMatchObject({ status: "done", inserted: 1, skipped: 0 });
    const rows = await sql()<{ event_id: string | null }[]>`
      SELECT event_id FROM public.scholarships WHERE org_id = ${f.org}`;
    expect(rows.map((r) => r.event_id)).toEqual([f.live]);
  });
});

// #2512 (Copilot overview on ce7fc1c53): a scholarship's discount_code_id makes its code eligible for the
// event's payments (discount_code_events). Only a code the import created may be named.
describe.skipIf(!client)("a scholarship naming a discount code the import did not create (#2512)", () => {
  const f = fixture();
  /** A code of this org that no import wrote: the one a bad plan points every scholarship at. */
  const unrelated = randomUUID();

  beforeAll(async () => {
    await seed(f, "Importer codes");
    await sql()`INSERT INTO public.discount_codes (id, org_id, code, discount_type, discount_value)
      VALUES (${unrelated}, ${f.org}, ${`STAFF-${unrelated.slice(0, 8)}`}, 'fixed', 500)`;
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  const scholarshipRow = (extra: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    year: YEAR,
    user_id: f.m1,
    promo_code: `SCHOL-${randomUUID().slice(0, 8)}`,
    discount_amount: 50,
    ...extra,
  });
  const scholarships = (columns: TableMapping["columns"]): TableMapping => {
    const base = table("scholarships", ["user_id", "promo_code", "discount_amount"], true);
    return { ...base, columns: [...base.columns, ...columns] };
  };

  async function expectRefused(
    p: MappingPlan,
    sources: Record<string, SourceRow[]>,
    reason: "reference_unowned" | "column_aliased" = "reference_unowned",
  ) {
    const codeEvents = await countRows("discount_code_events", f.org);
    const written = await countRows("scholarships", f.org);

    await expect(runMigration(p, f.org, portsFor(f.org, sources))).rejects.toMatchObject({ reason });

    expect(await countRows("scholarships", f.org)).toBe(written);
    expect(await countRows("discount_code_events", f.org)).toBe(codeEvents);
  }

  it("refuses a constant onto an unrelated code before anything is written", async () => {
    await expectRefused(
      plan([scholarships([{ kind: "constant", targetColumn: "discount_code_id", value: unrelated }])]),
      { scholarships: [scholarshipRow()] },
    );
    expect(await countRows("scholarships", f.org)).toBe(0);
    expect(await countRows("discount_code_events", f.org)).toBe(0);
  });

  it("refuses a raw copy onto an unrelated code before anything is written", async () => {
    await expectRefused(
      plan([scholarships([{ kind: "copy", sourceColumn: "discount_code_id", targetColumn: "discount_code_id" }])]),
      { scholarships: [scholarshipRow({ discount_code_id: unrelated })] },
    );
    expect(await countRows("scholarships", f.org)).toBe(0);
    expect(await countRows("discount_code_events", f.org)).toBe(0);
  });

  // Copilot r4562590121: the writer keeps the `discountCodeId` alias over `discount_code_id`, so the
  // alias would name the unrelated code past a rule keyed on the DB name.
  it.each([
    ["a constant", { kind: "constant", targetColumn: "discountCodeId", value: unrelated }],
    ["a raw copy", { kind: "copy", sourceColumn: "discount_code_id", targetColumn: "discountCodeId" }],
  ] as const)("refuses %s onto the code under its alias spelling before anything is written", async (_name, column) => {
    await expectRefused(
      plan([scholarships([column])]),
      { scholarships: [scholarshipRow({ discount_code_id: unrelated })] },
      "column_aliased",
    );
    expect(await countRows("scholarships", f.org)).toBe(0);
    expect(await countRows("discount_code_events", f.org)).toBe(0);
  });

  it("withholds a scholarship whose remap resolves to a code no id map of the org names", async () => {
    // The plan is owned, but its lookup hands the writer the unrelated code, as a forged or corrupt id
    // map would: the writer checks the code against the org's id maps and links nothing.
    const sourceCode = randomUUID();
    const p = plan([MAPPINGS.scholarships]);
    const real = portsFor(f.org, { scholarships: [scholarshipRow({ discount_code_id: sourceCode })] });
    const ports: RunnerPorts = {
      ...real,
      loadLookup: async (key) =>
        key === "scholarships:discount_codes" ? new Map([[sourceCode, unrelated]]) : real.loadLookup(key),
    };

    const result = await runMigration(p, f.org, ports);

    expect(resultOf(result, "scholarships")).toMatchObject({
      status: "incomplete",
      inserted: 0,
      notAttempted: { parent_missing: 1 },
    });
    expect(
      (resultOf(result, "scholarships")?.warnings ?? []).some((w) =>
        w.includes("their imported discount code is not in this organization"),
      ),
    ).toBe(true);
    expect(await countRows("scholarships", f.org)).toBe(0);
    expect(await countRows("discount_code_events", f.org)).toBe(0);
    expectRowsAccounted(result);
  });

  it("links the code the default plan synthesizes for the scholarship", async () => {
    const [codes, defaultScholarships] = ["discount_codes", "scholarships"].map((target) => {
      const mapping = WAFW_DEFAULT_PLAN.tables.find((t) => t.targetTable === target);
      if (!mapping) throw new Error(`default plan maps no ${target}`);
      return mapping;
    }) as [TableMapping, TableMapping];
    // The plan maps no profiles here, so the member resolves through the fixture's profile id map.
    const ownScholarships: TableMapping = {
      ...defaultScholarships,
      fkRemaps: defaultScholarships.fkRemaps.map((fk) =>
        fk.resolveVia === "member_id_to_profile_id"
          ? (MAPPINGS.scholarships.fkRemaps.find((own) => own.targetColumn === fk.targetColumn) ?? fk)
          : fk,
      ),
    };
    const row = scholarshipRow({ reason: "need", status: "assigned", used_at: null });

    const result = await runMigration(plan([codes, ownScholarships]), f.org, portsFor(f.org, { scholarships: [row] }));

    expect(resultOf(result, "scholarships")).toMatchObject({ status: "done", inserted: 1 });
    const [linked] = await sql()<{ code_id: string; mapped: string }[]>`
      SELECT s.discount_code_id AS code_id, m.target_id AS mapped
      FROM public.scholarships s
      JOIN public.migration_id_map m
        ON m.org_id = s.org_id AND m.source_table = 'scholarships:discount_codes' AND m.source_uuid = ${row.id}
      WHERE s.org_id = ${f.org}`;
    expect(linked?.code_id).toBe(linked?.mapped);
    expect(linked?.code_id).not.toBe(unrelated);
    const events = await sql()<{ discount_code_id: string; event_id: string }[]>`
      SELECT discount_code_id, event_id FROM public.discount_code_events WHERE org_id = ${f.org}`;
    expect(events).toEqual([{ discount_code_id: linked?.code_id, event_id: f.live }]);
  });

  // #2512 A1: a plan imports bike types under the discount codes' id-map key, keeping each id from a
  // source column, so the key would hold the unrelated code, and a later scholarship remapped through it
  // would name that code. One key names rows of one table only, so the bike types run is refused before
  // anything is written and the scholarship that follows resolves to no code.
  it("refuses bike types written under the discount codes' key, so no scholarship names the code", async () => {
    const bikeSource = randomUUID();
    const bikeTypes: TableMapping = {
      ...table("bike_types", ["name"], false),
      idMapKey: "scholarships:discount_codes",
      idStrategy: { kind: "source_column", column: "c" },
    };
    // m1's scholarship from the tests above would make the second run a conflict, hiding the link.
    await sql()`DELETE FROM public.scholarships WHERE org_id = ${f.org}`;
    const bikeTypesBefore = await countRows("bike_types", f.org);
    const codeEventsBefore = await countRows("discount_code_events", f.org);

    const forged = await runUnseeded(
      plan([bikeTypes]),
      f.org,
      portsFor(f.org, { bike_types: [{ id: bikeSource, name: `Forged-${bikeSource.slice(0, 8)}`, c: unrelated }] }),
    ).catch((error: unknown) => error);
    // The scholarship's plan is the default one: only the key's earlier contents could make it name the code.
    const scholarship = scholarshipRow({ discount_code_id: bikeSource });
    const after = await runUnseeded(
      plan([MAPPINGS.scholarships]),
      f.org,
      portsFor(f.org, { scholarships: [scholarship] }),
    );
    expect(resultOf(after, "scholarships")).toMatchObject({ conflicts: 0 });

    const linkedToUnrelated = await sql()<{ id: string }[]>`
      SELECT id FROM public.scholarships WHERE org_id = ${f.org} AND discount_code_id = ${unrelated}`;
    expect(linkedToUnrelated).toEqual([]);
    const codeEvents = await sql()<{ id: string }[]>`
      SELECT discount_code_id AS id FROM public.discount_code_events
      WHERE org_id = ${f.org} AND discount_code_id = ${unrelated}`;
    expect(codeEvents).toEqual([]);
    expect(await countRows("discount_code_events", f.org)).toBe(codeEventsBefore);
    expect(await countRows("bike_types", f.org)).toBe(bikeTypesBefore);
    expect(forged).toMatchObject({ reason: "key_conflict" });
  });

  it("withholds a scholarship whose code is imported only under another table's key", async () => {
    // The code is a target of an id map, but of one that names bike types: a scholarship may name
    // only a code under a key that writes discount codes.
    const sourceCode = randomUUID();
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${f.org}, 'bike_types', ${randomUUID()}, ${unrelated})`;
    const real = portsFor(f.org, { scholarships: [scholarshipRow({ discount_code_id: sourceCode })] });
    const ports: RunnerPorts = {
      ...real,
      loadLookup: async (key) =>
        key === "scholarships:discount_codes" ? new Map([[sourceCode, unrelated]]) : real.loadLookup(key),
    };
    const codeEvents = await countRows("discount_code_events", f.org);
    const written = await countRows("scholarships", f.org);

    const result = await runMigration(plan([MAPPINGS.scholarships]), f.org, ports);

    expect(resultOf(result, "scholarships")).toMatchObject({
      status: "incomplete",
      notAttempted: { parent_missing: 1 },
    });
    expect(await countRows("scholarships", f.org)).toBe(written);
    expect(await countRows("discount_code_events", f.org)).toBe(codeEvents);
    expectRowsAccounted(result);
  });
});

// #2512 cross-run key ownership (Copilot overview on 5a9b11937): one id-map key names rows of one table
// for the life of the org's import. The first write under a key records its table as a binding row,
// in the same fenced transaction; later plans that use the key for another table are refused.
describe.skipIf(!client)("id-map keys bound across runs (#2512)", () => {
  const f = fixture();
  /** A code of this org that no import wrote: the id run 1 keeps for its bike type. */
  const unrelated = randomUUID();

  beforeAll(async () => {
    await seed(f, "Importer key bindings");
    await sql()`INSERT INTO public.discount_codes (id, org_id, code, discount_type, discount_value)
      VALUES (${unrelated}, ${f.org}, ${`STAFF-${unrelated.slice(0, 8)}`}, 'fixed', 500)`;
  });

  afterAll(async () => {
    await cleanup(f.org);
  });

  const bindingOf = async (key: string) => {
    const rows = await sql()<{ target_id: string }[]>`
      SELECT target_id FROM public.migration_id_map
      WHERE org_id = ${f.org} AND source_table = ${KEY_TABLE_KEY} AND source_uuid = ${key}`;
    return rows.map((r) => r.target_id);
  };
  const bikeTypesUnder = (key: string): TableMapping => ({
    ...table("bike_types", ["name"], false),
    idMapKey: key,
    idStrategy: { kind: "source_column", column: "c" },
  });
  const bikeRow = (c: string = randomUUID()) => ({ id: randomUUID(), name: `Bike-${randomUUID().slice(0, 8)}`, c });

  // 22's scenario: run 1 writes bike types under K, keeping the unrelated code's id; run 2 claims K
  // for discount codes and remaps a scholarship's code through it. Run 2 is refused before any write.
  it("refuses a later plan that claims a key bound to bike types for discount codes", async () => {
    const key = `K-${randomUUID().slice(0, 8)}`;
    const bike = bikeRow(unrelated);
    const first = await runUnseeded(plan([bikeTypesUnder(key)]), f.org, portsFor(f.org, { bike_types: [bike] }));
    expect(resultOf(first, "bike_types")).toMatchObject({ status: "done", inserted: 1 });
    expect(await bindingOf(key)).toEqual([tableBindingId("bike_types")]);

    const codes: TableMapping = { ...table("discount_codes", ["code"], false), idMapKey: key };
    const viaKey: TableMapping = {
      ...MAPPINGS.scholarships,
      fkRemaps: MAPPINGS.scholarships.fkRemaps.map((fk) =>
        fk.targetColumn === "discount_code_id" ? { ...fk, mapKey: key } : fk,
      ),
    };
    const codeEvents = await countRows("discount_code_events", f.org);
    const scholarships = await countRows("scholarships", f.org);

    const second = await runUnseeded(
      plan([codes, viaKey]),
      f.org,
      portsFor(f.org, {
        discount_codes: [],
        scholarships: [
          {
            id: randomUUID(),
            year: YEAR,
            user_id: f.m1,
            promo_code: "P",
            discount_amount: 5,
            discount_code_id: bike.id,
          },
        ],
      }),
    ).catch((error: unknown) => error);

    expect(second).toMatchObject({ reason: "key_conflict", message: expect.stringContaining("names bike_types rows") });
    const linked = await sql()<{ id: string }[]>`
      SELECT id FROM public.scholarships WHERE org_id = ${f.org} AND discount_code_id = ${unrelated}`;
    expect(linked).toEqual([]);
    expect(await countRows("scholarships", f.org)).toBe(scholarships);
    expect(await countRows("discount_code_events", f.org)).toBe(codeEvents);
    expect(await bindingOf(key)).toEqual([tableBindingId("bike_types")]);
  });

  it("refuses a key bound in an earlier run when a later plan uses it for another table", async () => {
    const key = `K-${randomUUID().slice(0, 8)}`;
    await runUnseeded(plan([bikeTypesUnder(key)]), f.org, portsFor(f.org, { bike_types: [bikeRow()] }));
    const inventory = await countRows("bike_inventory", f.org);

    const later = await runUnseeded(
      plan([{ ...table("bike_inventory", ["name"], false), idMapKey: key }]),
      f.org,
      portsFor(f.org, { bike_inventory: [{ id: randomUUID(), name: "Cruiser" }] }),
    ).catch((error: unknown) => error);

    expect(later).toMatchObject({ reason: "key_conflict" });
    expect(await countRows("bike_inventory", f.org)).toBe(inventory);
  });

  it("refuses an unbound non-default key that already holds rows, and binds nothing", async () => {
    const key = `legacy-${randomUUID().slice(0, 8)}`;
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${f.org}, ${key}, ${randomUUID()}, ${randomUUID()})`;
    const bikeTypes = await countRows("bike_types", f.org);

    const run = await runUnseeded(
      plan([bikeTypesUnder(key)]),
      f.org,
      portsFor(f.org, { bike_types: [bikeRow()] }),
    ).catch((error: unknown) => error);

    expect(run).toMatchObject({ reason: "key_conflict", message: expect.stringContaining("before key binding") });
    expect(await countRows("bike_types", f.org)).toBe(bikeTypes);
    expect(await bindingOf(key)).toEqual([]);
  });

  it("re-runs a default-plan table under its default key, binding it to its default table", async () => {
    const bikeTypes = table("bike_types", ["name"], false);
    const rows = [{ id: randomUUID(), name: `Default-${randomUUID().slice(0, 8)}` }];

    const first = await runUnseeded(plan([bikeTypes]), f.org, portsFor(f.org, { bike_types: rows }));
    const again = await runUnseeded(plan([bikeTypes]), f.org, portsFor(f.org, { bike_types: rows }));

    expect(resultOf(first, "bike_types")).toMatchObject({ status: "done", inserted: 1 });
    expect(resultOf(again, "bike_types")).toMatchObject({ status: "done", inserted: 0, skipped: 1 });
    expect(await bindingOf("bike_types")).toEqual([tableBindingId("bike_types")]);
  });

  it("writes no binding when the run lost its lease before the write", async () => {
    const key = `K-${randomUUID().slice(0, 8)}`;
    const bikeTypes = await countRows("bike_types", f.org);
    const real = createRunnerPorts(
      { orgId: f.org, projectUrl: SOURCE, serviceRoleKey: "synthetic" },
      undefined,
      async () => {
        throw new LeaseLostError("run-lost");
      },
    );
    const ports: RunnerPorts = { ...real, readSource: async (name) => (name === "bike_types" ? [bikeRow()] : []) };

    const run = await runUnseeded(plan([bikeTypesUnder(key)]), f.org, ports).catch((error: unknown) => error);

    // The runner records a table's write failure as its error result; a fence in the preflight throws.
    const refused =
      run instanceof LeaseLostError ||
      resultOf(run as Awaited<ReturnType<typeof runUnseeded>>, "bike_types")?.status === "error";
    expect(refused).toBe(true);
    expect(await countRows("bike_types", f.org)).toBe(bikeTypes);
    expect(await bindingOf(key)).toEqual([]);
  });
});
