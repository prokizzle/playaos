// @vitest-environment node

/**
 * The importer's camp-year path against the backfill (playa-0i3qp.11.5.16). One annual row with a
 * value in every field-map column is imported into one org through `importMemberCampYears`, and
 * loaded as legacy rows into a second org that `backfillCanonicalEvents` then moves. Every mapped
 * column must come out the same on the participation, its camp details and the annual row.
 *
 * The backfill is global, so it runs inside a transaction this suite rolls back. Runs only under
 * `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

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

const { completeImportedCampYears, importMemberCampYears } = await import("./import-camp-years");
const { assertEventWritable } = await import("../org/event-writable");
const { resolveYearOnlyEvent } = await import("@playa-os/db");
const { dbAdmin } = await import("@playa-os/db/client");
const { ANNUAL_TO_CAMP_DETAILS, ANNUAL_TO_PARTICIPATION, toSnakeCase } = await import("./field-map");
const lifecycle = await import("../settings/camp-year-lifecycle");
const { backfillCanonicalEvents } = await import("../../../../scripts/backfill-canonical-events");

const YEAR = 2072;
const SOURCE_YEAR = {
  year: YEAR,
  status: "finalized" as const,
  startedAt: "2072-01-15T12:00:00.000Z",
  finalizedAt: "2072-09-10T12:00:00.000Z",
  rolledFromYear: null,
  lessonsLearned: "Bring more shade",
};

/** A value for every mapped annual column. The suite fails when the field map gains one not listed. */
const VALUES: Record<string, unknown> = {
  attendance_response: "attending",
  arrival_date: "2072-08-25",
  departure_date: "2072-09-02",
  is_build_week: true,
  is_strike: true,
  transport_mode: "burner_bus",
  ticket_status: "have_ticket",
  ticket_confirmation_number: "T-1",
  vehicle_pass_status: "have_pass",
  vehicle_pass_confirmation: "VP-1",
  ticket_notes: "Synthetic note",
  has_will_call_ticket: true,
  wants_bike_rental: true,
  bike_type_preference: "cruiser",
  cook_or_clean_preference: "cook",
  arrival_time: "14:00",
  build_arrival_date: "2072-08-20",
  burner_bus_arrival_date: "2072-08-25",
  burner_bus_arrival_time: "10:00:00",
  burner_air_arrival_date: "2072-08-25",
  burner_air_arrival_time: "11:00:00",
  private_plane_arrival_date: "2072-08-25",
  private_plane_arrival_time: "12:00:00",
  departure_time: "09:00",
  departure_transport_mode: "rv",
  burner_bus_departure_date: "2072-09-02",
  burner_bus_departure_time: "08:00:00",
  burner_air_departure_date: "2072-09-02",
  burner_air_departure_time: "07:00:00",
  private_plane_departure_date: "2072-09-02",
  private_plane_departure_time: "06:00:00",
  shelter_wizard_done: true,
  container_service: "shipping",
  container_item_count: 3,
  container_shipping_notes: "Two boxes",
};

const ANNUAL_COLUMNS = [...Object.keys(ANNUAL_TO_PARTICIPATION), ...Object.keys(ANNUAL_TO_CAMP_DETAILS)].map(
  toSnakeCase,
);
const PARTICIPATION_COLUMNS = Object.values(ANNUAL_TO_PARTICIPATION).map(toSnakeCase);
const DETAIL_COLUMNS = Object.values(ANNUAL_TO_CAMP_DETAILS).map(toSnakeCase);

const orgs = {
  imported: randomUUID(),
  backfilled: randomUUID(),
  rerun: randomUUID(),
  refused: randomUUID(),
  missingSource: randomUUID(),
};
const members = Object.fromEntries(Object.keys(orgs).map((key) => [key, randomUUID()])) as Record<
  keyof typeof orgs,
  string
>;
const invalidMember = randomUUID();
/** A source annual row with no values besides its member and year, in each org. */
const identityOnly = { imported: randomUUID(), backfilled: randomUUID() };
/** Every application decision the backfill distinguishes, with "none" for no application. */
const DECISIONS = ["approved", "waitlisted", "rejected", "none"] as const;
const parityMembers = Object.fromEntries(
  DECISIONS.map((decision) => [decision, { imported: randomUUID(), backfilled: randomUUID() }]),
) as Record<(typeof DECISIONS)[number], { imported: string; backfilled: string }>;
const allMembers = () => [
  ...Object.values(members),
  invalidMember,
  identityOnly.imported,
  identityOnly.backfilled,
  ...Object.values(parityMembers).flatMap((pair) => [pair.imported, pair.backfilled]),
];

function sql() {
  if (!client) throw new Error("no database");
  return client;
}

/** An in-memory stand-in for the importer's id-map store. */
function memoryStore() {
  const intents = new Map<number, { status: "planning" | "active" | "finalized" }>();
  const rows = new Map<string, string>();
  return {
    intents,
    rows,
    recordIntent: async (
      _tx: unknown,
      year: number,
      intent: { status: "planning" | "active" | "finalized" },
      _eventId: string,
    ) => {
      intents.set(year, intent);
    },
    recordRows: async (_tx: unknown, entries: { sourceUuid: string; participationId: string }[]) => {
      for (const entry of entries) rows.set(entry.sourceUuid, entry.participationId);
    },
  };
}

async function insertMember(orgId: string, profileId: string, decision: string | null) {
  await sql()`INSERT INTO auth.users (id, email) VALUES (${profileId}, ${`import-${profileId}@events.invalid`})`;
  await sql()`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
    VALUES (${profileId}, ${orgId}, ${profileId}, ${profileId.slice(0, 12)}, 'member', 'active')`;
  if (decision) {
    await sql()`INSERT INTO public.applications (org_id, user_id, year, decision, decision_made_at)
      VALUES (${orgId}, ${profileId}, ${YEAR}, ${decision}, now())`;
  }
}

type Row = Record<string, unknown>;

async function participationOf(tx: postgres.TransactionSql | postgres.Sql, orgId: string, profileId?: string) {
  const [row] = await tx<{ status: string; participation: Row; details: Row; annual: Row; event: string }[]>`
    SELECT p.status, to_jsonb(p) AS participation, to_jsonb(d) AS details, to_jsonb(m) AS annual, e.status AS event
    FROM public.event_participations p
    JOIN public.events e ON e.id = p.event_id
    LEFT JOIN public.camp_participation_details d ON d.participation_id = p.id AND d.org_id = p.org_id
    LEFT JOIN public.member_camp_years m ON m.org_id = p.org_id AND m.user_id = p.profile_id AND m.year = ${YEAR}
    WHERE p.org_id = ${orgId} AND (${profileId ?? null}::uuid IS NULL OR p.profile_id = ${profileId ?? null})`;
  return row;
}

const pick = (row: Row | undefined, columns: readonly string[]) =>
  Object.fromEntries(columns.map((column) => [column, row?.[column] ?? null]));

describe.skipIf(!client)("imported member camp years match the backfill", () => {
  beforeAll(async () => {
    for (const [key, id] of Object.entries(orgs)) {
      await sql()`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, ${`Import ${key}`}, ${`import-mcy-${id}`})`;
    }
    for (const decision of DECISIONS) {
      const application = decision === "none" ? null : decision;
      await insertMember(orgs.imported, parityMembers[decision].imported, application);
      await insertMember(orgs.backfilled, parityMembers[decision].backfilled, application);
    }
    await insertMember(orgs.rerun, members.rerun, null);
    await insertMember(orgs.refused, members.refused, null);
    await insertMember(orgs.missingSource, members.missingSource, null);
    await insertMember(orgs.imported, invalidMember, null);
    await insertMember(orgs.imported, identityOnly.imported, null);
    await insertMember(orgs.backfilled, identityOnly.backfilled, null);
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.camp_years (org_id, year, status, started_at, finalized_at, lessons_learned)
        VALUES (${orgs.backfilled}, ${YEAR}, 'finalized', ${SOURCE_YEAR.startedAt}, ${SOURCE_YEAR.finalizedAt},
          ${SOURCE_YEAR.lessonsLearned})`;
      for (const decision of DECISIONS) {
        await tx`INSERT INTO public.member_camp_years ${tx({
          id: randomUUID(),
          org_id: orgs.backfilled,
          user_id: parityMembers[decision].backfilled,
          year: YEAR,
          ...VALUES,
        })}`;
      }
      await tx`INSERT INTO public.member_camp_years ${tx({
        id: randomUUID(),
        org_id: orgs.backfilled,
        user_id: identityOnly.backfilled,
        year: YEAR,
      })}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const ids = Object.values(orgs);
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ANY(${ids})`;
      await withLegacyAnnualSeed(tx, async (seed) => {
        await seed`DELETE FROM public.member_camp_years WHERE org_id = ANY(${ids})`;
      });
      await tx`DELETE FROM public.applications WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${ids})`;
      await withLegacyAnnualSeed(tx, async (seed) => {
        await seed`DELETE FROM public.camp_years WHERE org_id = ANY(${ids})`;
      });
      await tx`DELETE FROM public.legacy_annual_write_audit WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.profiles WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${ids})`;
      await tx`DELETE FROM auth.users WHERE id = ANY(${allMembers()})`;
    });
    await client.end();
  });

  it("lists a value for every field-map column", () => {
    expect(Object.keys(VALUES).sort()).toEqual([...ANNUAL_COLUMNS].sort());
  });

  it("writes every mapped column and status as the backfill does, and archives the year only on completion", async () => {
    const store = memoryStore();
    const rows = [
      ...DECISIONS.map((decision) => ({
        sourceUuid: `mcy-${decision}`,
        profileId: parityMembers[decision].imported,
        year: YEAR,
        values: VALUES,
      })),
      // Identity only: the source row carries no field-map value, yet it is still an attended year.
      { sourceUuid: "mcy-identity", profileId: identityOnly.imported, year: YEAR, values: {} },
      // An inverted pair is refused on its own; the rest of the chunk still commits.
      {
        sourceUuid: "mcy-bad",
        profileId: invalidMember,
        year: YEAR,
        values: { arrival_date: "2072-09-02", departure_date: "2072-08-25" },
      },
    ];
    const result = await importMemberCampYears(orgs.imported, { rows, sourceYears: [SOURCE_YEAR] }, store);
    expect(result).toMatchObject({ refused: 1 });
    expect(result.participationIds).toHaveLength(DECISIONS.length + 1);
    expect(store.rows.get("mcy-approved")).toBeDefined();
    expect(store.rows.get("mcy-identity")).toBeDefined();
    expect(store.rows.has("mcy-bad")).toBe(false);
    expect(store.intents.get(YEAR)).toEqual({ status: "finalized" });

    // The year stays a draft until completion, so a later event-scoped import still lands on it: the
    // widget importer's year-only lookup finds the draft, and the event is writable.
    const pending = await resolveYearOnlyEvent(orgs.imported, YEAR);
    expect(pending).toMatchObject({ status: "matched", event: { status: "draft" } });
    const eventId = pending.status === "matched" ? pending.event.id : "";
    // Throws EventReadOnlyError for an archived event.
    await dbAdmin.transaction((tx) => assertEventWritable(tx, orgs.imported, eventId));

    // A held completion keeps the year planning and says why.
    const held = await completeImportedCampYears(
      orgs.imported,
      { sourceYears: [SOURCE_YEAR], intents: store.intents },
      "held for the test",
    );
    expect(held.warnings).toEqual(["held for the test"]);
    expect((await participationOf(sql(), orgs.imported, parityMembers.approved.imported))?.event).toBe("draft");

    expect(
      await completeImportedCampYears(orgs.imported, { sourceYears: [SOURCE_YEAR], intents: store.intents }, null),
    ).toEqual({ warnings: [] });

    const rollback = new Error("roll back the backfill");
    await expect(
      sql().begin(async (tx) => {
        await backfillCanonicalEvents(tx, true);
        const statuses: Record<string, unknown> = {};
        for (const decision of DECISIONS) {
          const imported = await participationOf(tx, orgs.imported, parityMembers[decision].imported);
          const backfilled = await participationOf(tx, orgs.backfilled, parityMembers[decision].backfilled);
          statuses[decision] = imported?.status;
          expect(imported?.status, decision).toBe(backfilled?.status);
          expect(imported?.event).toBe("archived");
          expect(imported?.event).toBe(backfilled?.event);
          expect(pick(imported?.participation, PARTICIPATION_COLUMNS)).toEqual(
            pick(backfilled?.participation, PARTICIPATION_COLUMNS),
          );
          expect(pick(imported?.details, DETAIL_COLUMNS)).toEqual(pick(backfilled?.details, DETAIL_COLUMNS));
          expect(pick(imported?.annual, ANNUAL_COLUMNS)).toEqual(pick(backfilled?.annual, ANNUAL_COLUMNS));
        }
        const importedIdentity = await participationOf(tx, orgs.imported, identityOnly.imported);
        const backfilledIdentity = await participationOf(tx, orgs.backfilled, identityOnly.backfilled);
        expect(importedIdentity?.annual, "identity-only annual row").not.toBeNull();
        expect(importedIdentity?.status).toBe(backfilledIdentity?.status);
        expect(pick(importedIdentity?.participation, PARTICIPATION_COLUMNS)).toEqual(
          pick(backfilledIdentity?.participation, PARTICIPATION_COLUMNS),
        );
        expect(pick(importedIdentity?.details, DETAIL_COLUMNS)).toEqual(
          pick(backfilledIdentity?.details, DETAIL_COLUMNS),
        );
        expect(pick(importedIdentity?.annual, ANNUAL_COLUMNS)).toEqual(
          pick(backfilledIdentity?.annual, ANNUAL_COLUMNS),
        );
        expect(statuses).toEqual({
          approved: "confirmed",
          waitlisted: "waitlisted",
          rejected: "declined",
          none: "legacy_unknown",
        });
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });

  it("a rerun with every row mapped writes nothing and leaves the annual row unchanged", async () => {
    const store = memoryStore();
    const rows = [{ sourceUuid: "mcy-r", profileId: members.rerun, year: YEAR, values: VALUES }];
    await importMemberCampYears(orgs.rerun, { rows, sourceYears: [SOURCE_YEAR] }, store);
    await completeImportedCampYears(orgs.rerun, { sourceYears: [SOURCE_YEAR], intents: store.intents }, null);
    const before = await participationOf(sql(), orgs.rerun);
    expect(before?.status).toBe("legacy_unknown");

    // The runner drops mapped rows, so a rerun passes none; the year is archived and is not reopened.
    const rerun = await importMemberCampYears(orgs.rerun, { rows: [], sourceYears: [SOURCE_YEAR] }, store);
    expect(rerun).toEqual({ participationIds: [], refused: 0, warnings: [] });
    const after = await participationOf(sql(), orgs.rerun);
    expect(after?.annual.updated_at).toBe(before?.annual.updated_at);
    expect(after?.event).toBe("archived");
  });

  it("a rerun completes a year an interrupted run provisioned but never completed", async () => {
    const orgId = orgs.refused;
    const store = memoryStore();
    // The interrupted run: the year opened (and its intent recorded), no completion.
    await lifecycle.openImportedCampYear(orgId, SOURCE_YEAR, {
      onCreated: (tx, eventId) => store.recordIntent(tx, YEAR, { status: "finalized" }, eventId),
    });
    const [planning] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(planning?.status).toBe("planning");

    expect(
      await completeImportedCampYears(orgId, { sourceYears: [SOURCE_YEAR], intents: store.intents }, null),
    ).toEqual({ warnings: [] });
    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("finalized");

    // Rows that arrive for the archived year now are refused, and nothing is written.
    const late = await importMemberCampYears(
      orgId,
      {
        rows: [{ sourceUuid: "mcy-late", profileId: members.refused, year: YEAR, values: VALUES }],
        sourceYears: [SOURCE_YEAR],
      },
      store,
    );
    expect(late).toMatchObject({ participationIds: [], refused: 1 });
    expect(late.warnings[0]).toMatch(/finalized in PlayaOS/);
    expect(await participationOf(sql(), orgId)).toBeUndefined();
  });

  it("refuses a year the source does not have", async () => {
    const store = memoryStore();
    const result = await importMemberCampYears(
      orgs.missingSource,
      {
        rows: [{ sourceUuid: "mcy-x", profileId: members.missingSource, year: YEAR + 1, values: {} }],
        sourceYears: [],
      },
      store,
    );
    expect(result).toEqual({
      participationIds: [],
      refused: 1,
      warnings: [`1 camp year row(s) not imported: ${YEAR + 1} has no camp_years row in the source.`],
    });
  });
});
