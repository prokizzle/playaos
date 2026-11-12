// @vitest-environment node

/**
 * The importer's camp-year path (playa-0i3qp.11.5.16): open a year as planning with a draft event,
 * write into it, then complete it to its source status. Each case uses its own org, on an isolated
 * local Supabase database. Runs only under `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local
 * DATABASE_URL).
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
const { campYearEventId } = await import("./camp-year-event-id");

const YEAR = 2071;
const FINALIZED_AT = "2071-09-10T12:00:00.000Z";
const orgs = {
  finalized: randomUUID(),
  completedTwice: randomUUID(),
  activeDated: randomUUID(),
  activeUndated: randomUUID(),
  existingFinalized: randomUUID(),
  existingActive: randomUUID(),
  ambiguous: randomUUID(),
  notPlanning: randomUUID(),
  secondActive: randomUUID(),
  rollover: randomUUID(),
  publishedCandidate: randomUUID(),
  missingStart: randomUUID(),
  missingYear: randomUUID(),
};

function sql() {
  if (!client) throw new Error("no database");
  return client;
}

function source(overrides: Partial<import("./camp-year-lifecycle").ImportedCampYear> = {}) {
  return {
    year: YEAR,
    status: "finalized" as const,
    startedAt: "2071-01-15T12:00:00.000Z",
    finalizedAt: FINALIZED_AT,
    rolledFromYear: null,
    lessonsLearned: "Bring more shade",
    ...overrides,
  };
}

async function yearOf(orgId: string, year = YEAR) {
  const [row] = await sql()<
    { status: string; finalized_at: string | null; lessons_learned: string | null; rolled_from_year: number | null }[]
  >`SELECT status, finalized_at::text, lessons_learned, rolled_from_year FROM public.camp_years
     WHERE org_id = ${orgId} AND year = ${year}`;
  return row;
}

async function eventsOf(orgId: string) {
  return sql()<{ id: string; status: string; source_event_id: string | null; archived_at: string | null }[]>`
    SELECT id, status, source_event_id, archived_at::text FROM public.events WHERE org_id = ${orgId} ORDER BY slug`;
}

async function insertYear(orgId: string, year: number, status: string) {
  await withLegacyAnnualSeed(sql(), async (tx) => {
    await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${orgId}, ${year}, ${status})`;
  });
}

async function insertEvent(orgId: string, slug: string, dated: boolean, status = "draft") {
  const id = randomUUID();
  await sql()`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
    VALUES (${id}, ${orgId}, ${slug}, ${slug}, ${status}, ${dated ? `${YEAR}-08-25` : null},
      ${dated ? `${YEAR}-09-02` : null}, ${dated ? "America/Los_Angeles" : null})`;
  return id;
}

describe.skipIf(!client)("imported camp years open as drafts and complete to their source status", () => {
  beforeAll(async () => {
    for (const [key, id] of Object.entries(orgs)) {
      await sql()`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, ${`Import ${key}`}, ${`import-year-${id}`})`;
    }
  });

  afterAll(async () => {
    if (!client) return;
    const ids = Object.values(orgs);
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ANY(${ids})`;
      await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.events WHERE org_id = ANY(${ids})`;
      await withLegacyAnnualSeed(tx, async (seed) => {
        await seed`UPDATE public.camp_years SET rolled_from_year = NULL WHERE org_id = ANY(${ids})`;
        await seed`DELETE FROM public.camp_years WHERE org_id = ANY(${ids})`;
      });
      await tx`DELETE FROM public.legacy_annual_write_audit WHERE org_id = ANY(${ids})`;
      await tx`DELETE FROM public.organizations WHERE id = ANY(${ids})`;
    });
    await client.end();
  });

  it("opens a missing year as planning with a draft event, then archives it on completion", async () => {
    const orgId = orgs.finalized;
    const eventId = campYearEventId(orgId, YEAR);

    const opened = await lifecycle.openImportedCampYear(orgId, source());
    expect(opened).toMatchObject({ created: true, eventId, refusal: null, event: { link: "minted" } });
    // A draft is admin-only (ADR-128): members never see the year's event while the import writes.
    expect(await eventsOf(orgId)).toEqual([{ id: eventId, status: "draft", source_event_id: null, archived_at: null }]);
    expect(await yearOf(orgId)).toMatchObject({ status: "planning", lessons_learned: "Bring more shade" });

    await expect(lifecycle.completeImportedCampYear(orgId, source())).resolves.toMatchObject({
      event: { eventId, blocker: null },
    });
    expect(await yearOf(orgId)).toMatchObject({ status: "finalized" });
    expect((await yearOf(orgId))?.finalized_at).toMatch(/^2071-09-10/);
    const [archived] = await eventsOf(orgId);
    expect(archived).toMatchObject({ id: eventId, status: "archived" });
    expect(archived?.archived_at).toMatch(/^2071-09-10/);
    // Both camp_years writes are sanctioned: the legacy annual audit logs neither (playa-0i3qp.11.5.10).
    const audited = await sql()`SELECT 1 FROM public.legacy_annual_write_audit WHERE org_id = ${orgId}`;
    expect(audited).toHaveLength(0);
  });

  it("completing twice is a no-op, and reopening the finalized year is refused without a change", async () => {
    const orgId = orgs.completedTwice;
    await lifecycle.openImportedCampYear(orgId, source());
    await lifecycle.completeImportedCampYear(orgId, source());
    const before = await eventsOf(orgId);
    expect(before).toEqual([expect.objectContaining({ status: "archived" })]);
    await expect(lifecycle.completeImportedCampYear(orgId, source())).resolves.toBeNull();
    await expect(lifecycle.openImportedCampYear(orgId, source())).resolves.toEqual({
      year: YEAR,
      created: false,
      eventId: null,
      refusal: "year_finalized",
      event: null,
    });
    expect(await eventsOf(orgId)).toEqual(before);
  });

  it("completes an active year by publishing its dated event", async () => {
    const orgId = orgs.activeDated;
    const eventId = await insertEvent(orgId, "burn", true);
    const opened = await lifecycle.openImportedCampYear(orgId, source({ status: "active" }));
    expect(opened).toMatchObject({ created: true, eventId, event: { link: "adopted" } });
    expect((await eventsOf(orgId))[0]?.status).toBe("draft");

    await expect(lifecycle.completeImportedCampYear(orgId, source({ status: "active" }))).resolves.toMatchObject({
      event: { eventId, publication: "published", blocker: null },
    });
    expect((await eventsOf(orgId))[0]?.status).toBe("published");
  });

  it("leaves an undated active year's event a draft that needs dates", async () => {
    const orgId = orgs.activeUndated;
    await lifecycle.openImportedCampYear(orgId, source({ status: "active" }));
    await expect(lifecycle.completeImportedCampYear(orgId, source({ status: "active" }))).resolves.toMatchObject({
      event: { publication: "needs_dates" },
    });
    expect((await eventsOf(orgId))[0]?.status).toBe("draft");
  });

  it("refuses an org's own finalized year and touches nothing", async () => {
    const orgId = orgs.existingFinalized;
    await insertYear(orgId, YEAR, "finalized");
    await insertEvent(orgId, "burn", true);
    const before = await eventsOf(orgId);
    await expect(lifecycle.openImportedCampYear(orgId, source())).resolves.toMatchObject({
      created: false,
      refusal: "year_finalized",
    });
    expect(await eventsOf(orgId)).toEqual(before);
    expect(await yearOf(orgId)).toMatchObject({ status: "finalized", lessons_learned: null });
  });

  it("writes into an org's own active year without changing its status", async () => {
    const orgId = orgs.existingActive;
    await insertYear(orgId, YEAR, "active");
    const eventId = await insertEvent(orgId, "burn", true, "published");
    await expect(lifecycle.openImportedCampYear(orgId, source())).resolves.toMatchObject({
      created: false,
      eventId,
      refusal: null,
    });
    expect(await yearOf(orgId)).toMatchObject({ status: "active", lessons_learned: null });
    // The import never completes a year it did not create; a completion here is refused by name.
    await expect(lifecycle.completeImportedCampYear(orgId, source())).rejects.toMatchObject({
      code: "conflict",
      detail: { refusal: "year_not_completable", status: "active" },
    });
    expect((await eventsOf(orgId))[0]?.status).toBe("published");
  });

  it("refuses a year several events claim and leaves nothing behind", async () => {
    const orgId = orgs.ambiguous;
    await insertEvent(orgId, "burn-a", true);
    await insertEvent(orgId, "burn-b", true);
    await expect(lifecycle.openImportedCampYear(orgId, source())).resolves.toMatchObject({
      created: false,
      eventId: null,
      refusal: "event_unresolved",
      event: { link: "ambiguous" },
    });
    expect(await yearOf(orgId)).toBeUndefined();
    expect(await eventsOf(orgId)).toHaveLength(2);
    const mappings = await sql()`SELECT 1 FROM public.event_migration_mappings WHERE org_id = ${orgId}`;
    expect(mappings).toHaveLength(0);
  });

  it("keeps a missing source start rather than starting a historical year after its finalization", async () => {
    const orgId = orgs.missingStart;
    const missing = source({ startedAt: null });
    await lifecycle.openImportedCampYear(orgId, missing);
    await lifecycle.completeImportedCampYear(orgId, missing);
    const [row] = await sql()<{ started_at: string | null; finalized_at: string | null }[]>`
      SELECT started_at::text, finalized_at::text FROM public.camp_years WHERE org_id = ${orgId} AND year = ${YEAR}`;
    const [provenance] = await sql()<{ started_at: string | null; finalized_at: string | null }[]>`
      SELECT started_at::text, finalized_at::text FROM public.legacy_camp_year_details
       WHERE org_id = ${orgId} AND event_id = ${campYearEventId(orgId, YEAR)}`;
    for (const copy of [row, provenance]) {
      expect(copy?.started_at).toBeNull();
      expect(copy?.finalized_at).toMatch(/^2071-09-10/);
    }
  });

  it("refuses a new year whose only event is published, and leaves that event live and unmapped", async () => {
    const orgId = orgs.publishedCandidate;
    const eventId = await insertEvent(orgId, "burn", true, "published");
    await expect(lifecycle.openImportedCampYear(orgId, source({ status: "active" }))).resolves.toMatchObject({
      created: false,
      eventId: null,
      refusal: "event_not_draft",
    });
    expect(await yearOf(orgId)).toBeUndefined();
    expect(await eventsOf(orgId)).toEqual([
      { id: eventId, status: "published", source_event_id: null, archived_at: null },
    ]);
    const mappings = await sql()`SELECT 1 FROM public.event_migration_mappings WHERE org_id = ${orgId}`;
    expect(mappings).toHaveLength(0);
  });

  // No intent record here (openImportedCampYear without onCreated): the active path needs one.
  it("refuses to complete a year that is no longer planning", async () => {
    const orgId = orgs.notPlanning;
    await lifecycle.openImportedCampYear(orgId, source());
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`UPDATE public.camp_years SET status = 'active' WHERE org_id = ${orgId} AND year = ${YEAR}`;
    });
    await expect(lifecycle.completeImportedCampYear(orgId, source())).rejects.toMatchObject({
      code: "conflict",
      detail: { refusal: "year_not_completable", status: "active" },
    });
    expect((await eventsOf(orgId))[0]?.status).toBe("draft");
  });

  it("names a missing year when asked to complete one the org does not have", async () => {
    await expect(lifecycle.completeImportedCampYear(orgs.missingYear, source())).rejects.toMatchObject({
      code: "not_found",
      year: YEAR,
      detail: { refusal: "year_missing" },
    });
  });

  it("refuses to complete a second active year and leaves it planning", async () => {
    const orgId = orgs.secondActive;
    await insertYear(orgId, YEAR + 1, "active");
    await lifecycle.openImportedCampYear(orgId, source({ status: "active" }));
    await expect(lifecycle.completeImportedCampYear(orgId, source({ status: "active" }))).rejects.toMatchObject({
      code: "conflict",
      detail: { refusal: "another_year_active", activeYear: YEAR + 1 },
    });
    expect(await yearOf(orgId)).toMatchObject({ status: "planning" });
  });

  it("links a rolled-over year to an imported predecessor, and drops a predecessor the org lacks", async () => {
    const orgId = orgs.rollover;
    const previous = source({ year: YEAR - 1, finalizedAt: "2070-09-10T12:00:00.000Z" });
    await lifecycle.openImportedCampYear(orgId, previous);
    await lifecycle.completeImportedCampYear(orgId, previous);
    const next = source({ status: "active", rolledFromYear: YEAR - 1 });
    await lifecycle.openImportedCampYear(orgId, next);
    expect(await yearOf(orgId)).toMatchObject({ rolled_from_year: YEAR - 1 });
    const linked = (await eventsOf(orgId)).find((e) => e.id === campYearEventId(orgId, YEAR));
    expect(linked?.source_event_id).toBe(campYearEventId(orgId, YEAR - 1));

    const orphan = source({ year: YEAR + 5, rolledFromYear: YEAR + 4 });
    await expect(lifecycle.openImportedCampYear(orgId, orphan)).resolves.toMatchObject({ created: true });
    expect(await yearOf(orgId, YEAR + 5)).toMatchObject({ rolled_from_year: null });
  });
});
