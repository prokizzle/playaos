// @vitest-environment node

/**
 * The camp-year lifecycle keeps the year's main event in step, one transaction per transition
 * (playa-0i3qp.11.5.6, ADR-132 amendment). Each case uses its own org, on an isolated local
 * Supabase database. Runs only under `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL).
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

const lifecycle = await import("./camp-year-lifecycle");
const { getPlanningYear, getPlanningYears } = await import("./camp-year-lifecycle-reads");
const { campYearEventId, sourceFingerprint } = await import("./camp-year-event-id");
const { ACTIVE_YEAR_NEEDS_DATES } = await import("./camp-year-event-sync");
const { insertImportantDate } = await import("./important-dates-admin");
const { lockOrgYearOwnership } = await import("../participation/org-lock");
const { recordImportedYearVerified, unverifiedImportedYearBlocker, unverifiedImportedYears } = await import(
  "./camp-year-import-intent"
);
const { eventIdsInLockOrder } = await import("../org/event-lock-order");
const { resolveYearOnlyEvent } = await import("@playa-os/db");
const { dbAdmin } = await import("@playa-os/db/client");
const { events } = await import("@playa-os/db/schema");
const { sql: dsql } = await import("drizzle-orm");
const { archiveOrgEvent, publishOrgEvent, updateOrgEvent } = await import("../org/event-writes");

const YEAR = 2061;
const orgs = {
  start: randomUUID(),
  activateDated: randomUUID(),
  close: randomUUID(),
  backfilled: randomUUID(),
  ambiguous: randomUUID(),
  adopt: randomUUID(),
  failure: randomUUID(),
  lessons: randomUUID(),
  lessonsDraft: randomUUID(),
  race: randomUUID(),
  predecessorRace: randomUUID(),
  finalizeRace: randomUUID(),
  archivedMapped: randomUUID(),
  activateArchivedMapped: randomUUID(),
  activateArchivedOnly: randomUUID(),
  foreignProvenance: randomUUID(),
  provenanceAdopt: randomUUID(),
  publishTarget: randomUUID(),
  archiveTarget: randomUUID(),
  publishRace: randomUUID(),
  resyncRecovery: randomUUID(),
  mixedCaseId: randomUUID(),
  resyncFinalized: randomUUID(),
  finalizeNextPlanning: randomUUID(),
  finalizeNextActive: randomUUID(),
  rolloverNextExists: randomUUID(),
  rolloverNextFinalized: randomUUID(),
  closeThenRollover: randomUUID(),
  closeUndatedRepeat: randomUUID(),
  rolloverOtherActive: randomUUID(),
  rolloverExistingOtherActive: randomUUID(),
  closeNextImported: randomUUID(),
  closeNextVerified: randomUUID(),
  closeNextArchived: randomUUID(),
  closeNextAmbiguous: randomUUID(),
  rolloverPastGap: randomUUID(),
  closeBeforePlanning: randomUUID(),
  activateRepeat: randomUUID(),
  activateOtherActive: randomUUID(),
  closeRace: randomUUID(),
  severalPlanning: randomUUID(),
  importedYear: randomUUID(),
  verifiedImportedYear: randomUUID(),
  operatorFinalize: randomUUID(),
  operatorFinalizeUndated: randomUUID(),
  operatorFinalizeActivated: randomUUID(),
  operatorFinalizeAhead: randomUUID(),
  operatorFinalizeAheadNoIntent: randomUUID(),
};

function sql() {
  if (!client) throw new Error("no database");
  return client;
}

async function eventsOf(orgId: string) {
  return sql()<{ id: string; status: string; slug: string; source_event_id: string | null }[]>`
    SELECT id, status, slug, source_event_id FROM public.events WHERE org_id = ${orgId} ORDER BY slug`;
}

async function mappingOf(orgId: string, year: number) {
  const [row] = await sql()<
    { target_event_id: string | null; status: string; blocking_reason: string | null; source_fingerprint: string }[]
  >`
    SELECT target_event_id, status, blocking_reason, source_fingerprint FROM public.event_migration_mappings
     WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}`;
  return row;
}

/** What the canonical-event backfill fingerprints for a camp_years row. */
async function campYearFingerprint(orgId: string, year: number) {
  const [row] = await sql()<{ source_json: string }[]>`
    SELECT to_jsonb(cy)::text AS source_json FROM public.camp_years cy WHERE org_id = ${orgId} AND year = ${year}`;
  return row ? sourceFingerprint(row.source_json) : null;
}

async function insertYear(orgId: string, year: number, status: string) {
  await withLegacyAnnualSeed(
    sql(),
    (tx) => tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${orgId}, ${year}, ${status})`,
  );
}

async function insertEvent(
  orgId: string,
  slug: string,
  dates: { start: string; end: string } | null,
  id: string = randomUUID(),
) {
  await sql()`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
    VALUES (${id}, ${orgId}, ${slug}, ${slug}, 'draft', ${dates?.start ?? null}, ${dates?.end ?? null},
      ${dates ? "America/Los_Angeles" : null})`;
  return id;
}

async function yearsOf(orgId: string) {
  const rows = await sql()<{ year: number; status: string }[]>`
    SELECT year, status FROM public.camp_years WHERE org_id = ${orgId} ORDER BY year`;
  return Object.fromEntries(rows.map((row) => [row.year, row.status]));
}

const burnOf = (year: number) => ({ start: `${year}-08-25`, end: `${year}-09-02` });

describe.skipIf(!client)("camp-year lifecycle mints and mirrors the main event (playa-0i3qp.11.5.6)", () => {
  beforeAll(async () => {
    for (const [key, id] of Object.entries(orgs)) {
      await sql()`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, ${`Lifecycle ${key}`}, ${`lifecycle-${id}`})`;
    }
  });

  afterAll(async () => {
    if (!client) return;
    const ids = Object.values(orgs);
    await withLegacyAnnualSeed(client, async (tx) => {
      // The orgs first, in id order, as the canonical-event backfill takes them. Without it this
      // cleanup held event and mapping rows and then waited on the backfill's SHARE lock on camp_years
      // while the backfill waited on those rows (40P01 on #2442, playa-0i3qp.11.5.15).
      await tx`SELECT id FROM public.organizations WHERE id = ANY(${ids}) ORDER BY id FOR NO KEY UPDATE`;
      await tx`DELETE FROM public.important_dates WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.migration_id_map WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.camp_years SET rolled_from_year = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${ids})`;
    });
    await client.end();
  });

  it("start creates the camp year, its event, provenance and mapping together; the year resolves to it", async () => {
    const orgId = orgs.start;
    const started = await lifecycle.startCampYear(orgId, YEAR);
    const eventId = campYearEventId(orgId, YEAR);
    // No invented dates: the event stays a draft, and the result says it needs dates to be public.
    expect(started.event).toEqual({
      eventId,
      link: "minted",
      publication: "needs_dates",
      blocker: "active_camp_year_requires_validated_event_dates_and_timezone",
    });
    expect(await eventsOf(orgId)).toEqual([
      { id: eventId, status: "draft", slug: `camp-year-${YEAR}`, source_event_id: null },
    ]);
    const [details] = await sql()<{ source_year: number; source_status: string }[]>`
      SELECT source_year, source_status FROM public.legacy_camp_year_details WHERE org_id = ${orgId}`;
    expect(details).toEqual({ source_year: YEAR, source_status: "active" });
    expect(await mappingOf(orgId, YEAR)).toMatchObject({ target_event_id: eventId, status: "unresolved" });
    expect(await resolveYearOnlyEvent(orgId, YEAR)).toMatchObject({ status: "matched", event: { id: eventId } });
  });

  it("activating a year whose event has dates publishes it and maps the year", async () => {
    const orgId = orgs.activateDated;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "summer-burn", burnOf(YEAR));
    const activated = await lifecycle.activateCampYear(orgId, YEAR);
    expect(activated.event).toEqual({ eventId, link: "adopted", publication: "published", blocker: null });
    expect((await eventsOf(orgId))[0]?.status).toBe("published");
    expect(await mappingOf(orgId, YEAR)).toMatchObject({ target_event_id: eventId, status: "mapped" });
  });

  it("an imported year with its intent record publishes, but is never finalized or archived (playa-0i3qp.11.5.13)", async () => {
    const orgId = orgs.importedYear;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.activateCampYear(orgId, YEAR);
    // What openImportedCampYear's onCreated writes for a year the importer provisioned.
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:finalized`}, ${eventId})`;
    const refusal = /Camp year 2061 was imported and has rows still to verify/;

    await expect(lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false })).rejects.toThrow(refusal);
    await expect(archiveOrgEvent({ orgId, actorProfileId: randomUUID() }, eventId)).rejects.toThrow(refusal);

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("active");
    expect(await eventsOf(orgId)).toEqual([{ id: eventId, status: "published", slug: "burn", source_event_id: null }]);
  });

  it("an imported year the operator verified finalizes from the portal again (playa-0i3qp.11.5.13)", async () => {
    const orgId = orgs.verifiedImportedYear;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.activateCampYear(orgId, YEAR);
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:finalized`}, ${eventId}),
             (${orgId}, 'camp_years:import_verified', ${String(YEAR)}, ${eventId})`;

    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("finalized");
  });

  it("the operator finalize completes an imported planning year and records it verified in the same transaction", async () => {
    const orgId = orgs.operatorFinalize;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:active`}, ${eventId})`;
    const source = {
      year: YEAR,
      status: "active" as const,
      startedAt: null,
      finalizedAt: null,
      rolledFromYear: null,
      lessonsLearned: null,
    };
    const onCompleted = (tx: Parameters<typeof recordImportedYearVerified>[0], completedEventId: string) =>
      recordImportedYearVerified(tx, orgId, YEAR, completedEventId);

    await lifecycle.completeImportedCampYear(orgId, source, { onCompleted });
    // A rerun after a crash finds the year at its status and records the marker once.
    await lifecycle.completeImportedCampYear(orgId, source, { onCompleted });

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("active");
    const markers = await sql()<{ target_id: string }[]>`
      SELECT target_id FROM public.migration_id_map
       WHERE org_id = ${orgId} AND source_table = 'camp_years:import_verified' AND source_uuid = ${String(YEAR)}`;
    expect(markers).toEqual([{ target_id: eventId }]);
    const blocker = await dbAdmin.transaction((tx) => unverifiedImportedYearBlocker(tx, orgId, YEAR));
    expect(blocker).toBeNull();
  });

  // Copilot 4547546222: an undated active year keeps its event as a draft with the date blocker.
  it("the operator finalize verifies a source-active year whose event has no dates, keeping the date blocker", async () => {
    const orgId = orgs.operatorFinalizeUndated;
    await insertYear(orgId, YEAR, "planning");
    // No candidate event is dated in the year, so the lifecycle mints the year's event, undated.
    const eventId = campYearEventId(orgId, YEAR);
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:active`}, ${eventId})`;
    const source = {
      year: YEAR,
      status: "active" as const,
      startedAt: null,
      finalizedAt: null,
      rolledFromYear: null,
      lessonsLearned: null,
    };

    await lifecycle.completeImportedCampYear(orgId, source, {
      onCompleted: (tx, completedEventId) => recordImportedYearVerified(tx, orgId, YEAR, completedEventId),
    });

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("active");
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: eventId,
      status: "unresolved",
      blocking_reason: ACTIVE_YEAR_NEEDS_DATES,
    });
    const markers = await sql()<{ target_id: string }[]>`
      SELECT target_id FROM public.migration_id_map
       WHERE org_id = ${orgId} AND source_table = 'camp_years:import_verified' AND source_uuid = ${String(YEAR)}`;
    expect(markers).toEqual([{ target_id: eventId }]);
  });

  // Copilot 4547546138: an admin may activate an unverified imported year; the finalize still finishes it.
  it("the operator finalize finishes an imported year an admin activated when the source year is finalized", async () => {
    const orgId = orgs.operatorFinalizeActivated;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:finalized`}, ${eventId})`;
    await lifecycle.activateCampYear(orgId, YEAR);
    const source = {
      year: YEAR,
      status: "finalized" as const,
      startedAt: null,
      finalizedAt: `${YEAR}-09-10T00:00:00.000Z`,
      rolledFromYear: null,
      lessonsLearned: null,
    };

    await lifecycle.completeImportedCampYear(orgId, source, {
      onCompleted: (tx, completedEventId) => recordImportedYearVerified(tx, orgId, YEAR, completedEventId),
    });

    const [year] = await sql()<{ status: string; started_at: string | null }[]>`
      SELECT status, started_at::text FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("finalized");
    // The source has no start, so the start the activation stamped stays.
    expect(year?.started_at).not.toBeNull();
    const [event] = await sql()<{ status: string }[]>`SELECT status FROM public.events WHERE id = ${eventId}`;
    expect(event?.status).toBe("archived");
    const markers = await sql()<{ target_id: string }[]>`
      SELECT target_id FROM public.migration_id_map
       WHERE org_id = ${orgId} AND source_table = 'camp_years:import_verified' AND source_uuid = ${String(YEAR)}`;
    expect(markers).toEqual([{ target_id: eventId }]);
  });

  // Copilot (080758b): a year activated here while the source is still planning is verified, not moved back.
  it("the operator finalize verifies an imported year activated ahead of a planning source and keeps it active", async () => {
    const orgId = orgs.operatorFinalizeAhead;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR}:planning`}, ${eventId})`;
    await lifecycle.activateCampYear(orgId, YEAR);
    const source = {
      year: YEAR,
      status: "planning" as const,
      startedAt: null,
      finalizedAt: null,
      rolledFromYear: null,
      lessonsLearned: null,
    };

    await expect(
      lifecycle.completeImportedCampYear(orgId, source, {
        onCompleted: (tx, completedEventId) => recordImportedYearVerified(tx, orgId, YEAR, completedEventId),
      }),
    ).resolves.toBeNull();

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("active");
    const markers = await sql()<{ target_id: string }[]>`
      SELECT target_id FROM public.migration_id_map
       WHERE org_id = ${orgId} AND source_table = 'camp_years:import_verified' AND source_uuid = ${String(YEAR)}`;
    expect(markers).toEqual([{ target_id: eventId }]);
  });

  it("refuses to verify an active year ahead of a planning source when the import did not create it", async () => {
    const orgId = orgs.operatorFinalizeAheadNoIntent;
    await insertYear(orgId, YEAR, "planning");
    await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.activateCampYear(orgId, YEAR);
    const source = {
      year: YEAR,
      status: "planning" as const,
      startedAt: null,
      finalizedAt: null,
      rolledFromYear: null,
      lessonsLearned: null,
    };

    await expect(
      lifecycle.completeImportedCampYear(orgId, source, {
        onCompleted: (tx, completedEventId) => recordImportedYearVerified(tx, orgId, YEAR, completedEventId),
      }),
    ).rejects.toMatchObject({ code: "conflict", detail: { refusal: "year_not_completable", status: "active" } });

    const [year] = await sql()<{ status: string }[]>`
      SELECT status FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    expect(year?.status).toBe("active");
    const markers = await sql()`
      SELECT 1 FROM public.migration_id_map
       WHERE org_id = ${orgId} AND source_table = 'camp_years:import_verified'`;
    expect(markers).toHaveLength(0);
  });

  it("closing archives the year's event, which is then read-only, and makes the next year active with a draft event", async () => {
    const orgId = orgs.close;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.activateCampYear(orgId, YEAR);
    await sql()`INSERT INTO public.important_dates (org_id, title, date, year, category, event_id)
      VALUES (${orgId}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event', ${eventId})`;

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });
    const nextId = campYearEventId(orgId, YEAR + 1);
    expect(closed.event).toMatchObject({ eventId, publication: null, blocker: null });
    expect(closed.next).toEqual({
      year: YEAR + 1,
      // Active, but no dates are invented: the new event stays a draft until an admin dates it.
      event: { eventId: nextId, link: "minted", publication: "needs_dates", blocker: ACTIVE_YEAR_NEEDS_DATES },
      activationBlocker: null,
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
    expect(await eventsOf(orgId)).toEqual([
      { id: eventId, status: "archived", slug: "burn", source_event_id: null },
      { id: nextId, status: "draft", slug: `camp-year-${YEAR + 1}`, source_event_id: eventId },
    ]);
    // The rollover passed the minted event to rollover_year_into_event, so the cloned date joined it.
    const clones = await sql()<{ event_id: string | null }[]>`
      SELECT event_id FROM public.important_dates WHERE org_id = ${orgId} AND year = ${YEAR + 1}`;
    expect(clones).toEqual([{ event_id: nextId }]);

    await expect(
      insertImportantDate(orgId, {
        title: "Late add",
        description: "",
        date: `${YEAR}-08-30`,
        endDate: null,
        category: "event",
        notifyDaysBefore: [],
        year: YEAR,
        eventId,
        isSystem: false,
      }),
    ).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
  });

  it("a rollover that refuses the next year's only event leaves the cloned dates annual", async () => {
    const orgId = orgs.foreignProvenance;
    await insertYear(orgId, YEAR, "finalized");
    // Dated in the next year, but its provenance says it was another year's event.
    const foreignId = await insertEvent(orgId, "older-burn", burnOf(YEAR + 1));
    await sql()`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
      VALUES (${orgId}, ${foreignId}, ${YEAR + 5}, 'planning')`;
    await sql()`INSERT INTO public.important_dates (org_id, title, date, year, category)
      VALUES (${orgId}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event')`;

    const next = await lifecycle.rolloverCampYear(orgId, YEAR);

    expect(next.event).toEqual({
      eventId: null,
      link: "blocked",
      publication: null,
      blocker: "camp_year_event_mapped_to_other_year",
    });
    expect(next.activationBlocker).toBe("event_unresolved");
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning" });
    // The year-only rule would pick the event by its start date; the lifecycle refuses it and passes no target.
    const clones = await sql()<{ event_id: string | null }[]>`
      SELECT event_id FROM public.important_dates WHERE org_id = ${orgId} AND year = ${YEAR + 1}`;
    expect(clones).toEqual([{ event_id: null }]);
  });

  it("a rollover adopts an undated event that only provenance puts in the next year, and the clones join it", async () => {
    const orgId = orgs.provenanceAdopt;
    // Finalized through the lifecycle, so this year has the mapped event the rollover links from.
    await insertYear(orgId, YEAR, "active");
    await sql()`INSERT INTO public.important_dates (org_id, title, date, year, category)
      VALUES (${orgId}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event')`;
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });
    // No start date: only its legacy camp-year provenance places it in the next year.
    const nextId = await insertEvent(orgId, "next-burn", null);
    await sql()`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
      VALUES (${orgId}, ${nextId}, ${YEAR + 1}, 'planning')`;

    const next = await lifecycle.rolloverCampYear(orgId, YEAR);

    expect(next.event).toEqual({
      eventId: nextId,
      link: "adopted",
      publication: "needs_dates",
      blocker: ACTIVE_YEAR_NEEDS_DATES,
    });
    expect((await eventsOf(orgId)).find((row) => row.id === nextId)?.source_event_id).toBe(
      campYearEventId(orgId, YEAR),
    );
    const clones = await sql()<{ event_id: string | null }[]>`
      SELECT event_id FROM public.important_dates WHERE org_id = ${orgId} AND year = ${YEAR + 1}`;
    expect(clones).toEqual([{ event_id: nextId }]);
  });

  it("a backfilled org keeps every id, and the mapping fingerprint tracks the camp_years row", async () => {
    const orgId = orgs.backfilled;
    const eventId = campYearEventId(orgId, YEAR);
    // The backfill's output for a planning year: the event, its provenance and a mapped mapping.
    await insertYear(orgId, YEAR, "planning");
    await sql()`INSERT INTO public.events (id, org_id, slug, name, status)
      VALUES (${eventId}, ${orgId}, ${`camp-year-${YEAR}`}, 'Backfilled', 'draft')`;
    await sql()`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
      VALUES (${orgId}, ${eventId}, ${YEAR}, 'planning')`;
    await sql()`INSERT INTO public.event_migration_mappings (source_table, source_key, org_id, target_table,
        target_event_id, status, source_fingerprint)
      VALUES ('camp_years', ${String(YEAR)}, ${orgId}, 'events', ${eventId}, 'mapped', ${await campYearFingerprint(orgId, YEAR)})`;

    await lifecycle.activateCampYear(orgId, YEAR);
    await lifecycle.saveCampYearLessons(orgId, YEAR, "Bring more shade");
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });

    expect((await eventsOf(orgId)).map((row) => [row.id, row.status])).toEqual([[eventId, "archived"]]);
    const mapping = await mappingOf(orgId, YEAR);
    expect(mapping).toMatchObject({ target_event_id: eventId, status: "mapped" });
    // A backfill rerun compares this fingerprint; it matches, so the rerun neither fails nor re-keys.
    expect(mapping?.source_fingerprint).toBe(await campYearFingerprint(orgId, YEAR));
    const [details] = await sql()<{ lessons_learned: string | null; source_status: string }[]>`
      SELECT lessons_learned, source_status FROM public.legacy_camp_year_details WHERE org_id = ${orgId}`;
    expect(details).toEqual({ lessons_learned: "Bring more shade", source_status: "finalized" });
  });

  it("a rollover into a year several events claim mints nothing and records the ambiguity", async () => {
    const orgId = orgs.ambiguous;
    await insertYear(orgId, YEAR, "finalized");
    await insertEvent(orgId, "regional", { start: `${YEAR + 1}-03-01`, end: `${YEAR + 1}-03-02` });
    await insertEvent(orgId, "burn", burnOf(YEAR + 1));
    const next = await lifecycle.rolloverCampYear(orgId, YEAR);
    expect(next.event).toEqual({
      eventId: null,
      link: "ambiguous",
      publication: null,
      blocker: "camp_year_event_ambiguous",
    });
    expect(next.activationBlocker).toBe("event_unresolved");
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning" });
    expect(await eventsOf(orgId)).toHaveLength(2);
    expect(await mappingOf(orgId, YEAR + 1)).toMatchObject({ target_event_id: null, status: "unresolved" });
  });

  it("a rollover adopts the next year's only event and links it to this year's", async () => {
    const orgId = orgs.adopt;
    await insertYear(orgId, YEAR, "active");
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });
    const nextId = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));
    const next = await lifecycle.rolloverCampYear(orgId, YEAR);
    // The event already has dates and a timezone, so the activation rule publishes it.
    expect(next.event).toEqual({ eventId: nextId, link: "adopted", publication: "published", blocker: null });
    const rows = await eventsOf(orgId);
    expect(rows.find((row) => row.id === nextId)?.source_event_id).toBe(campYearEventId(orgId, YEAR));
  });

  it("a failure mid-transition leaves neither the camp year nor its event", async () => {
    const orgId = orgs.failure;
    // Fail at the last write of the transaction: the mapping insert.
    await sql().unsafe(`
      CREATE OR REPLACE FUNCTION public.lifecycle_test_refuse() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'refused by test'; END $$`);
    await sql().unsafe(`
      CREATE TRIGGER lifecycle_test_refuse BEFORE INSERT ON public.event_migration_mappings
        FOR EACH ROW WHEN (NEW.org_id = '${orgId}') EXECUTE FUNCTION public.lifecycle_test_refuse()`);
    try {
      // Drizzle wraps the trigger's exception; the database error is its cause.
      await expect(lifecycle.startCampYear(orgId, YEAR)).rejects.toMatchObject({
        cause: expect.objectContaining({ message: "refused by test" }),
      });
    } finally {
      await sql()`DROP TRIGGER lifecycle_test_refuse ON public.event_migration_mappings`;
      await sql()`DROP FUNCTION public.lifecycle_test_refuse()`;
    }
    const [{ years, eventCount, details }] = await sql()<{ years: number; eventCount: number; details: number }[]>`
      SELECT (SELECT count(*)::int FROM public.camp_years WHERE org_id = ${orgId}) AS years,
             (SELECT count(*)::int FROM public.events WHERE org_id = ${orgId}) AS "eventCount",
             (SELECT count(*)::int FROM public.legacy_camp_year_details WHERE org_id = ${orgId}) AS details`;
    expect({ years, eventCount, details }).toEqual({ years: 0, eventCount: 0, details: 0 });
  });

  it("saving lessons never mints an event for a year that has none", async () => {
    const orgId = orgs.lessons;
    await insertYear(orgId, YEAR, "finalized");
    await expect(lifecycle.saveCampYearLessons(orgId, YEAR, "Notes")).resolves.toEqual({ year: YEAR, event: null });
    expect(await eventsOf(orgId)).toEqual([]);
  });

  it("saving lessons mirrors provenance only: an active year's dated draft stays a draft", async () => {
    const orgId = orgs.lessonsDraft;
    await insertYear(orgId, YEAR, "planning");
    const started = await lifecycle.activateCampYear(orgId, YEAR);
    const eventId = campYearEventId(orgId, YEAR);
    expect(started.event).toMatchObject({ eventId, publication: "needs_dates" });
    // What updateOrgEvent does without publishing: the draft gains dates and a timezone.
    await sql()`UPDATE public.events SET start_date = ${burnOf(YEAR).start}, end_date = ${burnOf(YEAR).end},
      timezone = 'America/Los_Angeles' WHERE id = ${eventId}`;

    await expect(lifecycle.saveCampYearLessons(orgId, YEAR, "More shade")).resolves.toEqual({
      year: YEAR,
      event: null,
    });

    const [event] = await sql()<{ status: string; published_at: string | null }[]>`
      SELECT status, published_at::text FROM public.events WHERE id = ${eventId}`;
    expect(event).toEqual({ status: "draft", published_at: null });
    const mapping = await mappingOf(orgId, YEAR);
    expect(mapping).toMatchObject({
      target_event_id: eventId,
      status: "unresolved",
      blocking_reason: ACTIVE_YEAR_NEEDS_DATES,
    });
    expect(mapping?.source_fingerprint).toBe(await campYearFingerprint(orgId, YEAR));
    const [details] = await sql()<{ lessons_learned: string | null; source_status: string }[]>`
      SELECT lessons_learned, source_status FROM public.legacy_camp_year_details WHERE org_id = ${orgId}`;
    expect(details).toEqual({ lessons_learned: "More shade", source_status: "active" });
  });

  it("a rollover racing an event create into the next year waits for it and adopts that event", async () => {
    const orgId = orgs.race;
    await insertYear(orgId, YEAR, "finalized");
    let rollover: ReturnType<typeof lifecycle.rolloverCampYear> | undefined;
    // What createOrgEvent does in its transaction: the year-ownership lock, then the insert.
    const createdId = await dbAdmin.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      await lockOrgYearOwnership(tx, orgId);
      const [row] = await tx
        .insert(events)
        .values({
          orgId,
          slug: "burn",
          name: "Burn",
          status: "draft",
          startDate: `${YEAR + 1}-08-25`,
          endDate: `${YEAR + 1}-09-02`,
          timezone: "UTC",
        })
        .returning({ id: events.id });
      rollover = lifecycle.rolloverCampYear(orgId, YEAR);
      rollover.catch(() => undefined);
      await waitForBlockedBy(pid);
      return row?.id;
    });
    await expect(rollover).resolves.toMatchObject({ event: { eventId: createdId, link: "adopted" } });
    expect(await eventsOf(orgId)).toHaveLength(1);
  });

  it("a rollover racing a source-only event edit that locks the predecessor first waits, then links", async () => {
    const orgId = orgs.predecessorRace;
    // The predecessor sorts first, so an edit locking the pair in id order takes it before the target.
    const [predecessorId, targetId] = eventIdsInLockOrder([randomUUID(), randomUUID()]);
    await insertYear(orgId, YEAR, "active");
    await insertEvent(orgId, "burn", burnOf(YEAR), predecessorId);
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });
    await insertEvent(orgId, "next-burn", burnOf(YEAR + 1), targetId);

    let rollover: ReturnType<typeof lifecycle.rolloverCampYear> | undefined;
    // updateOrgEvent setting the target's source: lockEventAndSource takes the pair FOR UPDATE in id
    // order. Split into its two row locks so the rollover starts between them.
    await dbAdmin.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      await tx.execute(dsql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${predecessorId} FOR UPDATE`);
      rollover = lifecycle.rolloverCampYear(orgId, YEAR);
      rollover.catch(() => undefined);
      // The rollover waits on the predecessor before it locks the target, so the edit can take it.
      await waitForBlockedBy(pid);
      await tx.execute(dsql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${targetId} FOR UPDATE`);
      await tx.execute(
        dsql`UPDATE public.events SET source_event_id = ${predecessorId} WHERE org_id = ${orgId} AND id = ${targetId}`,
      );
    });
    await expect(rollover).resolves.toMatchObject({
      year: YEAR + 1,
      event: { eventId: targetId, link: "adopted", blocker: null },
    });
    const rows = await eventsOf(orgId);
    expect(rows.find((row) => row.id === targetId)?.source_event_id).toBe(predecessorId);
  });

  it("a finalize with rollover racing a source edit that locks next year's event first waits, then links", async () => {
    const orgId = orgs.finalizeRace;
    // Next year's event sorts first: an edit setting its source locks it before this year's event.
    const [nextId, currentId] = eventIdsInLockOrder([randomUUID(), randomUUID()]);
    await insertYear(orgId, YEAR, "active");
    await insertEvent(orgId, "burn", burnOf(YEAR), currentId);
    await insertEvent(orgId, "next-burn", burnOf(YEAR + 1), nextId);

    let finalize: ReturnType<typeof lifecycle.finalizeCampYear> | undefined;
    await dbAdmin.transaction(async (tx) => {
      const [{ pid }] = (await tx.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      await tx.execute(dsql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${nextId} FOR UPDATE`);
      finalize = lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });
      finalize.catch(() => undefined);
      // The finalize waits on next year's event before it locks this year's, so the edit can take it.
      await waitForBlockedBy(pid);
      await tx.execute(dsql`SELECT id FROM public.events WHERE org_id = ${orgId} AND id = ${currentId} FOR UPDATE`);
      await tx.execute(
        dsql`UPDATE public.events SET source_event_id = ${currentId} WHERE org_id = ${orgId} AND id = ${nextId}`,
      );
    });
    await expect(finalize).resolves.toMatchObject({
      event: { eventId: currentId },
      next: { year: YEAR + 1, event: { eventId: nextId, link: "adopted", blocker: null } },
    });
  });

  it("an open year whose mapped event was archived on its own reports it blocked, not needs_dates", async () => {
    const orgId = orgs.archivedMapped;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.activateCampYear(orgId, YEAR);
    // What archiveOrgEvent leaves: the event archived while its camp year stays active.
    await sql()`UPDATE public.events SET status = 'archived', archived_at = now() WHERE id = ${eventId}`;

    const resynced = await lifecycle.activateCampYear(orgId, YEAR);
    expect(resynced.event).toEqual({
      eventId,
      link: "blocked",
      publication: null,
      blocker: "camp_year_event_archived",
    });
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: eventId,
      status: "unresolved",
      blocking_reason: "camp_year_event_archived",
    });
  });

  // Archiving is terminal, so a refusal would leave the year in planning for good.
  it("activating a planning year whose mapped event is archived works and reports the event blocked", async () => {
    const orgId = orgs.activateArchivedMapped;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await lifecycle.resyncCampYear(orgId, YEAR);
    expect(await mappingOf(orgId, YEAR)).toMatchObject({ target_event_id: eventId });
    await sql()`UPDATE public.events SET status = 'archived', archived_at = now() WHERE id = ${eventId}`;

    await expect(lifecycle.activateCampYear(orgId, YEAR)).resolves.toMatchObject({
      event: { eventId, link: "blocked", publication: null, blocker: "camp_year_event_archived" },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "active" });
    expect((await eventsOf(orgId)).map((e) => e.status)).toEqual(["archived"]);
  });

  it("activating a planning year whose only event is archived works and links no event", async () => {
    const orgId = orgs.activateArchivedOnly;
    await insertYear(orgId, YEAR, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    await sql()`UPDATE public.events SET status = 'archived', archived_at = now() WHERE id = ${eventId}`;

    await expect(lifecycle.activateCampYear(orgId, YEAR)).resolves.toMatchObject({
      event: { eventId: null, link: "blocked", publication: null, blocker: "camp_year_event_archived" },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "active" });
    expect((await eventsOf(orgId)).map((e) => e.status)).toEqual(["archived"]);
  });

  // Copilot 4533998929: an event write on a lifecycle-owned target refreshes the year's mapping.
  it("publishing an undated active year's event once it has dates maps the year and clears the blocker", async () => {
    const orgId = orgs.publishTarget;
    await lifecycle.startCampYear(orgId, YEAR);
    const eventId = campYearEventId(orgId, YEAR);
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      status: "unresolved",
      blocking_reason: ACTIVE_YEAR_NEEDS_DATES,
    });

    const ctx = { orgId, actorProfileId: randomUUID() };
    await updateOrgEvent(ctx, eventId, { startDate: `${YEAR}-08-25`, endDate: `${YEAR}-09-02`, timezone: "UTC" });
    await publishOrgEvent(ctx, eventId);

    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: eventId,
      status: "mapped",
      blocking_reason: null,
    });
  });

  it("archiving an open year's event records the year blocked in the same write", async () => {
    const orgId = orgs.archiveTarget;
    await lifecycle.startCampYear(orgId, YEAR);
    const eventId = campYearEventId(orgId, YEAR);

    await archiveOrgEvent({ orgId, actorProfileId: randomUUID() }, eventId);

    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: eventId,
      status: "unresolved",
      blocking_reason: "camp_year_event_archived",
    });
  });

  // Copilot 4534276002: Postgres matches a mixed-case id; the lifecycle path must compare the same way.
  it("an archive given the target's id in upper case takes the lifecycle path and transitions", async () => {
    const orgId = orgs.mixedCaseId;
    await lifecycle.startCampYear(orgId, YEAR);
    const eventId = campYearEventId(orgId, YEAR);

    await expect(
      archiveOrgEvent({ orgId, actorProfileId: randomUUID() }, eventId.toUpperCase()),
    ).resolves.toMatchObject({
      id: eventId,
      status: "archived",
    });
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      status: "unresolved",
      blocking_reason: "camp_year_event_archived",
    });
  });

  // Copilot 4534275983: an owned year left ambiguous needs an explicit way back.
  it("a resync links an ambiguous year once the extra event is re-dated, and later writes refresh it", async () => {
    const orgId = orgs.resyncRecovery;
    const ctx = { orgId, actorProfileId: randomUUID() };
    const keep = await insertEvent(orgId, "burn", burnOf(YEAR));
    const extra = await insertEvent(orgId, "extra", burnOf(YEAR));
    await expect(lifecycle.startCampYear(orgId, YEAR)).resolves.toMatchObject({ event: { link: "ambiguous" } });
    expect(await mappingOf(orgId, YEAR)).toMatchObject({ target_event_id: null, status: "unresolved" });

    // Neither write targets a lifecycle-owned mapping, so neither reconciles the year.
    await updateOrgEvent(ctx, extra, { startDate: `${YEAR + 3}-08-25`, endDate: `${YEAR + 3}-09-02` });
    await publishOrgEvent(ctx, keep);
    expect(await mappingOf(orgId, YEAR)).toMatchObject({ target_event_id: null, status: "unresolved" });

    await expect(lifecycle.resyncCampYear(orgId, YEAR)).resolves.toEqual({
      year: YEAR,
      event: { eventId: keep, link: "adopted", publication: "published", blocker: null },
    });
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: keep,
      status: "mapped",
      blocking_reason: null,
    });
    expect(await lifecycle.campYearsWithUnresolvedEvent(orgId)).toEqual([]);

    // The year's mapping now targets the event, so an event write refreshes it as before.
    await archiveOrgEvent(ctx, keep);
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      status: "unresolved",
      blocking_reason: "camp_year_event_archived",
    });
    expect(await lifecycle.campYearsWithUnresolvedEvent(orgId)).toEqual([YEAR]);
  });

  it("a finalize with rollover makes an existing planning next year active: no clones, its event mapped", async () => {
    const orgId = orgs.finalizeNextPlanning;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 1, "planning");
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    const nextId = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));
    await sql()`INSERT INTO public.important_dates (org_id, title, date, year, category)
      VALUES (${orgId}, 'Build week', ${`${YEAR}-08-20`}, ${YEAR}, 'event')`;

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toEqual({
      year: YEAR + 1,
      event: { eventId: nextId, link: "adopted", publication: "published", blocker: null },
      activationBlocker: null,
    });
    const rows = await eventsOf(orgId);
    expect(rows.find((row) => row.id === eventId)?.status).toBe("archived");
    // The year was not rolled over (no rolled_from_year), so its event takes no predecessor link.
    expect(rows.find((row) => row.id === nextId)).toMatchObject({ status: "published", source_event_id: null });
    expect(await mappingOf(orgId, YEAR + 1)).toMatchObject({ target_event_id: nextId, status: "mapped" });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
    // The existing year was not re-created, so nothing was cloned into it.
    const clones = await sql()`SELECT 1 FROM public.important_dates WHERE org_id = ${orgId} AND year = ${YEAR + 1}`;
    expect(clones).toHaveLength(0);
  });

  it("a finalize with rollover leaves an existing non-planning next year alone", async () => {
    const orgId = orgs.finalizeNextActive;
    await insertYear(orgId, YEAR, "active");
    // One active year per org, so the non-planning next year here is a finalized one.
    await insertYear(orgId, YEAR + 1, "finalized");

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toBeNull();
    const years = await sql()<{ year: number; status: string }[]>`
      SELECT year, status FROM public.camp_years WHERE org_id = ${orgId} ORDER BY year`;
    expect(years).toEqual([
      { year: YEAR, status: "finalized" },
      { year: YEAR + 1, status: "finalized" },
    ]);
  });

  // The deployed clients close and roll over in two requests.
  it("a separate close then rollover leaves the next year active; a repeated rollover conflicts and changes nothing", async () => {
    const orgId = orgs.closeThenRollover;
    await lifecycle.startCampYear(orgId, YEAR);
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized" });

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).resolves.toMatchObject({
      year: YEAR + 1,
      activationBlocker: null,
      event: { link: "minted", publication: "needs_dates" },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).rejects.toMatchObject({
      code: "conflict",
      message: `Year ${YEAR + 1} already exists`,
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("a repeated close conflicts and leaves the year the first one started active", async () => {
    const orgId = orgs.closeUndatedRepeat;
    await lifecycle.startCampYear(orgId, YEAR);
    await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    await expect(lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true })).rejects.toMatchObject({
      code: "conflict",
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
    expect((await eventsOf(orgId)).map((row) => row.status)).toEqual(["archived", "draft"]);
  });

  it("two closes at once start the next year once", async () => {
    const orgId = orgs.closeRace;
    await lifecycle.startCampYear(orgId, YEAR);

    const results = await Promise.allSettled([
      lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true }),
      lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true }),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("a standalone rollover makes an existing planning next year active, so a stuck camp recovers", async () => {
    const orgId = orgs.rolloverNextExists;
    await insertYear(orgId, YEAR, "finalized");
    await insertYear(orgId, YEAR + 1, "planning");
    const nextId = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).resolves.toEqual({
      year: YEAR + 1,
      event: { eventId: nextId, link: "adopted", publication: "published", blocker: null },
      activationBlocker: null,
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("a standalone rollover into a finalized next year still conflicts and changes nothing", async () => {
    const orgId = orgs.rolloverNextFinalized;
    await insertYear(orgId, YEAR, "finalized");
    await insertYear(orgId, YEAR + 1, "finalized");

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).rejects.toMatchObject({
      code: "conflict",
      message: `Year ${YEAR + 1} already exists`,
    });
    expect(await eventsOf(orgId)).toEqual([]);
  });

  it("a rollover while another year is active creates the next year in planning and says why", async () => {
    const orgId = orgs.rolloverOtherActive;
    await insertYear(orgId, YEAR, "finalized");
    await insertYear(orgId, YEAR + 3, "active");

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).resolves.toMatchObject({
      year: YEAR + 1,
      activationBlocker: "another_year_active",
      event: { publication: null },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning", [YEAR + 3]: "active" });
  });

  it("a rollover into an existing planning year while another is active conflicts with the reason", async () => {
    const orgId = orgs.rolloverExistingOtherActive;
    await insertYear(orgId, YEAR, "finalized");
    await insertYear(orgId, YEAR + 1, "planning");
    await insertYear(orgId, YEAR + 3, "active");

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("another camp year is active"),
    });
    // Rolled back whole: no minted event, no mapping.
    expect(await eventsOf(orgId)).toEqual([]);
    expect(await mappingOf(orgId, YEAR + 1)).toBeUndefined();
  });

  it("a close keeps an unverified imported next year in planning, and an explicit activate still works", async () => {
    const orgId = orgs.closeNextImported;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 1, "planning");
    const nextId = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR + 1}:planning`}, ${nextId})`;

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toEqual({
      year: YEAR + 1,
      event: { eventId: nextId, link: "adopted", publication: null, blocker: null },
      activationBlocker: "import_unverified",
    });
    expect(await unverifiedImportedYears(dbAdmin, orgId)).toEqual([YEAR + 1]);
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning" });
    expect((await eventsOf(orgId)).find((row) => row.id === nextId)?.status).toBe("draft");

    // A rollover is automatic activation too, so it refuses with the reason.
    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("imported and is not verified yet"),
    });
    await lifecycle.activateCampYear(orgId, YEAR + 1);
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("a close makes an imported next year active once the operator verified it", async () => {
    const orgId = orgs.closeNextVerified;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 1, "planning");
    const nextId = await insertEvent(orgId, "next-burn", null);
    await sql()`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
      VALUES (${orgId}, ${nextId}, ${YEAR + 1}, 'planning')`;
    await sql()`INSERT INTO public.migration_id_map (org_id, source_table, source_uuid, target_id)
      VALUES (${orgId}, 'camp_years:import_intent', ${`${YEAR + 1}:planning`}, ${nextId}),
             (${orgId}, 'camp_years:import_verified', ${String(YEAR + 1)}, ${nextId})`;

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toMatchObject({ activationBlocker: null, event: { publication: "needs_dates" } });
    expect(await unverifiedImportedYears(dbAdmin, orgId)).toEqual([]);
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("a close keeps a next year whose event is archived in planning; activating it gets the camp moving again", async () => {
    const orgId = orgs.closeNextArchived;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 1, "planning");
    const nextId = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));
    await sql()`UPDATE public.events SET status = 'archived', archived_at = now() WHERE id = ${nextId}`;

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toMatchObject({
      activationBlocker: "event_archived",
      event: { link: "blocked", blocker: "camp_year_event_archived" },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning" });

    await lifecycle.activateCampYear(orgId, YEAR + 1);
    const nextClosed = await lifecycle.finalizeCampYear(orgId, YEAR + 1, { rollover: true });
    expect(nextClosed.next).toMatchObject({ year: YEAR + 2, activationBlocker: null });
    expect(await yearsOf(orgId)).toEqual({
      [YEAR]: "finalized",
      [YEAR + 1]: "finalized",
      [YEAR + 2]: "active",
    });
  });

  it("a rollover into a gap before a finalized year leaves it in planning; an explicit activate works", async () => {
    const orgId = orgs.rolloverPastGap;
    await insertYear(orgId, YEAR, "finalized");
    await insertYear(orgId, YEAR + 5, "finalized");
    const gapId = await insertEvent(orgId, "gap-burn", burnOf(YEAR + 1));

    await expect(lifecycle.rolloverCampYear(orgId, YEAR)).resolves.toMatchObject({
      year: YEAR + 1,
      activationBlocker: "later_year_finalized",
      event: { eventId: gapId, publication: null },
    });
    expect((await eventsOf(orgId)).find((row) => row.id === gapId)?.status).toBe("draft");
    // The latest finalized year still starts the year after it.
    await expect(lifecycle.rolloverCampYear(orgId, YEAR + 5)).resolves.toMatchObject({ activationBlocker: null });
    await lifecycle.finalizeCampYear(orgId, YEAR + 6, { rollover: false });
    await lifecycle.activateCampYear(orgId, YEAR + 1);
    expect((await yearsOf(orgId))[YEAR + 1]).toBe("active");
  });

  it("a later year that is only in planning does not stop a close from starting the next year", async () => {
    const orgId = orgs.closeBeforePlanning;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 2, "planning");

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toMatchObject({ year: YEAR + 1, activationBlocker: null });
  });

  it("a close keeps an ambiguous next year in planning; re-dating the extra event lets it activate", async () => {
    const orgId = orgs.closeNextAmbiguous;
    await insertYear(orgId, YEAR, "active");
    const keep = await insertEvent(orgId, "next-burn", burnOf(YEAR + 1));
    const extra = await insertEvent(orgId, "extra", burnOf(YEAR + 1));

    const closed = await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });

    expect(closed.next).toMatchObject({ activationBlocker: "event_unresolved", event: { link: "ambiguous" } });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "planning" });

    await updateOrgEvent({ orgId, actorProfileId: randomUUID() }, extra, {
      startDate: `${YEAR + 5}-08-25`,
      endDate: `${YEAR + 5}-09-02`,
    });
    await expect(lifecycle.activateCampYear(orgId, YEAR + 1)).resolves.toMatchObject({
      event: { eventId: keep, publication: "published", blocker: null },
    });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "finalized", [YEAR + 1]: "active" });
  });

  it("activating twice keeps the first start time", async () => {
    const orgId = orgs.activateRepeat;
    await insertYear(orgId, YEAR, "planning");
    const startedAt = async () => {
      const [row] = await sql()<{ started_at: string }[]>`
        SELECT started_at::text FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
      return row?.started_at;
    };
    const first = await lifecycle.activateCampYear(orgId, YEAR);
    const started = await startedAt();

    await expect(lifecycle.activateCampYear(orgId, YEAR)).resolves.toMatchObject({
      year: YEAR,
      event: { eventId: first.event.eventId, publication: "needs_dates" },
    });
    expect(await startedAt()).toBe(started);
  });

  it("activating a planning year while another is active conflicts and changes nothing", async () => {
    const orgId = orgs.activateOtherActive;
    await insertYear(orgId, YEAR, "active");
    await insertYear(orgId, YEAR + 1, "planning");

    await expect(lifecycle.activateCampYear(orgId, YEAR + 1)).rejects.toMatchObject({ code: "conflict" });
    expect(await yearsOf(orgId)).toEqual({ [YEAR]: "active", [YEAR + 1]: "planning" });
  });

  it("getPlanningYear returns the newest of several planning years, whatever the insert order", async () => {
    const orgId = orgs.severalPlanning;
    // The newest is not inserted last, so insert order alone would not return it.
    for (const year of [YEAR + 4, YEAR + 2, YEAR + 3]) await insertYear(orgId, year, "planning");
    await insertYear(orgId, YEAR + 5, "finalized");

    expect(await getPlanningYear(orgId)).toMatchObject({ year: YEAR + 4, status: "planning" });
    expect(await getPlanningYears(orgId)).toEqual([YEAR + 4, YEAR + 3, YEAR + 2]);
  });

  it("a resync refuses a finalized year and changes nothing, so it never archives", async () => {
    const orgId = orgs.resyncFinalized;
    await insertYear(orgId, YEAR, "finalized");
    const first = await insertEvent(orgId, "burn", burnOf(YEAR));
    await insertEvent(orgId, "extra", burnOf(YEAR));
    const before = await eventsOf(orgId);

    await expect(lifecycle.resyncCampYear(orgId, YEAR)).rejects.toMatchObject({ code: "conflict" });

    expect(await eventsOf(orgId)).toEqual(before);
    expect(before.find((e) => e.id === first)?.status).toBe("draft");
    expect(await mappingOf(orgId, YEAR)).toBeUndefined();
  });

  it("an archive whose event a year start adopts after the unlocked read reruns on the lifecycle path", async () => {
    const orgId = orgs.publishRace;
    const eventId = await insertEvent(orgId, "burn", burnOf(YEAR));
    let start: ReturnType<typeof lifecycle.startCampYear> | undefined;
    let archive: ReturnType<typeof archiveOrgEvent> | undefined;
    // Hold the event's row lock so the start queues on it first, then the archive queues behind it
    // having read "not a lifecycle target". The start adopts (and, dated, publishes) the event first.
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SELECT id FROM public.events WHERE id = ${eventId} FOR UPDATE`;
      start = lifecycle.startCampYear(orgId, YEAR);
      start.catch(() => undefined);
      await waitForBlockedBy(pid, 1);
      archive = archiveOrgEvent({ orgId, actorProfileId: randomUUID() }, eventId);
      archive.catch(() => undefined);
      await waitForBlockedBy(pid, 2);
    });

    await expect(start).resolves.toMatchObject({ event: { eventId, link: "adopted" } });
    await expect(archive).resolves.toMatchObject({ id: eventId, status: "archived" });
    // Only the lifecycle path refreshes the mapping; the one-row path would leave it mapped.
    expect(await mappingOf(orgId, YEAR)).toMatchObject({
      target_event_id: eventId,
      status: "unresolved",
      blocking_reason: "camp_year_event_archived",
    });
  });
});

/**
 * Resolve once `waiters` backends queue behind a lock `blockerPid` holds. A second waiter on the
 * same row queues behind the first waiter's tuple lock, so a backend blocked by one already blocked
 * counts too.
 */
async function waitForBlockedBy(blockerPid: number, waiters = 1, timeoutMs = 3_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      WITH direct AS (
        SELECT pid FROM pg_stat_activity WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))
      )
      SELECT count(*)::int AS waiting FROM pg_stat_activity a
       WHERE ${blockerPid}::int = ANY(pg_blocking_pids(a.pid))
          OR EXISTS (SELECT 1 FROM direct d WHERE d.pid = ANY(pg_blocking_pids(a.pid)))`;
    if ((row?.waiting ?? 0) >= waiters) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the open transaction");
}
