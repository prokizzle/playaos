// @vitest-environment node

import { campYearEventId } from "@playa-os/portal-data/settings/camp-year-event-id";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

/**
 * playa-0i3qp.11.5.6: once the camp-year lifecycle has written a year's mapping it owns that year
 * (`event_migration_mappings.owner = 'lifecycle'`), and a canonical-event backfill rerun writes none
 * of the year's event, provenance or mapping (ADR-132 amendment).
 *
 * Each end state is built by calling the real lifecycle (start, activate, finalize, rollover,
 * lessons), `archiveOrgEvent`, `updateOrgEvent`, and an outside camp_years edit, never by seeding the
 * rows the lifecycle would leave. Only a legacy year the lifecycle never touched is inserted directly;
 * the backfill maps that one as usual, so its own rows are left out of the comparison. After two
 * backfill runs every other event, provenance and mapping row of these orgs is byte-identical,
 * updated_at included.
 *
 * It lives in packages/db rather than beside the lifecycle in portal-data because it imports the
 * backfill from scripts/, which only this package's test tsconfig type-checks. Runs only under
 * `pnpm test:rls` (REQUIRE_RLS_TESTS plus a local DATABASE_URL); each scenario uses its own org.
 */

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const lifecycle = await import("@playa-os/portal-data/settings/camp-year-lifecycle");
const { archiveOrgEvent, updateOrgEvent } = await import("@playa-os/portal-data/org/event-writes");

const YEAR = 2062;
const dated = { startDate: `${YEAR}-08-25`, endDate: `${YEAR}-09-02`, timezone: "America/Los_Angeles" };

function sql() {
  if (!client) throw new Error("no database");
  return client;
}

function ctx(orgId: string) {
  return { orgId, actorProfileId: randomUUID() };
}

async function mappedEventId(orgId: string, year: number): Promise<string> {
  const [row] = await sql()<{ target_event_id: string | null }[]>`
    SELECT target_event_id FROM public.event_migration_mappings
     WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(year)}`;
  if (!row?.target_event_id) throw new Error(`camp year ${year} has no mapped event`);
  return row.target_event_id;
}

/**
 * Every row of these orgs a backfill could write, as JSON text, so any change is a diff. Leaves out
 * the backfill's own rows for `legacyEventIds` (legacy years the lifecycle never owned) and every
 * mapping it owns.
 */
async function snapshot(orgIds: string[], legacyEventIds: string[]) {
  return sql()<{ kind: string; row: string }[]>`
    SELECT 'event' AS kind, to_jsonb(e)::text AS row FROM public.events e
     WHERE e.org_id = ANY(${orgIds}::uuid[]) AND e.id <> ALL(${legacyEventIds}::uuid[])
    UNION ALL
    SELECT 'details', to_jsonb(d)::text FROM public.legacy_camp_year_details d
     WHERE d.org_id = ANY(${orgIds}::uuid[]) AND d.event_id <> ALL(${legacyEventIds}::uuid[])
    UNION ALL
    SELECT 'work-weekend', to_jsonb(w)::text FROM public.work_weekend_event_details w
     WHERE w.org_id = ANY(${orgIds}::uuid[])
    UNION ALL
    SELECT 'mapping', to_jsonb(m)::text FROM public.event_migration_mappings m
     WHERE m.org_id = ANY(${orgIds}::uuid[])
       AND ((m.source_table = 'camp_years' AND m.owner = 'lifecycle') OR m.source_table = 'summer_camp_events')
    ORDER BY 1, 2`;
}

/** End states, each reached through the lifecycle and the event writes an admin would use. */
interface Scenario {
  /** Camp years the lifecycle owns once built. */
  years: number;
  /** Legacy years inserted directly, which the backfill maps itself. */
  legacyYears?: number[];
  build: (orgId: string) => Promise<void>;
  /** What each backfill run reports skipping for this org, when not only the owned camp years. */
  skipped?: Record<string, { lifecycleOwned: number }>;
}

const scenarios: Record<string, Scenario> = {
  startedNeedsDates: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
    },
  },
  activatedPublished: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await updateOrgEvent(ctx(orgId), await mappedEventId(orgId, YEAR), dated);
      await lifecycle.activateCampYear(orgId, YEAR);
    },
  },
  finalized: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: false });
    },
  },
  finalizedRolledOver: {
    years: 2,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await lifecycle.finalizeCampYear(orgId, YEAR, { rollover: true });
      await lifecycle.saveCampYearLessons(orgId, YEAR + 1, "Bring more shade");
    },
  },
  // Copilot 4533793043: a rollover from a finalized year with no mapped predecessor leaves the
  // minted planning event unresolved; an admin archives it, then a lessons save.
  rolloverWithoutPredecessorArchived: {
    years: 1,
    legacyYears: [YEAR],
    build: async (orgId) => {
      await withLegacyAnnualSeed(
        sql(),
        (tx) => tx`INSERT INTO public.camp_years (org_id, year, status, finalized_at)
        VALUES (${orgId}, ${YEAR}, 'finalized', now())`,
      );
      await lifecycle.rolloverCampYear(orgId, YEAR);
      await archiveOrgEvent(ctx(orgId), await mappedEventId(orgId, YEAR + 1));
      await lifecycle.saveCampYearLessons(orgId, YEAR + 1, "Archived early");
    },
  },
  activeArchivedByAdmin: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await archiveOrgEvent(ctx(orgId), await mappedEventId(orgId, YEAR));
      await lifecycle.saveCampYearLessons(orgId, YEAR, "Closed by an admin");
    },
  },
  // Copilot 4533793082: a camp_years edit outside the lifecycle, then a lessons autosave.
  editedOutsideThenLessons: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await withLegacyAnnualSeed(
        sql(),
        (tx) => tx`UPDATE public.camp_years SET lessons_learned = 'edited outside'
        WHERE org_id = ${orgId} AND year = ${YEAR}`,
      );
      await lifecycle.saveCampYearLessons(orgId, YEAR, "Autosaved");
    },
  },
  editedOutsideOnly: {
    years: 1,
    build: async (orgId) => {
      await lifecycle.startCampYear(orgId, YEAR);
      await withLegacyAnnualSeed(
        sql(),
        (tx) => tx`UPDATE public.camp_years SET lessons_learned = 'edited outside'
        WHERE org_id = ${orgId} AND year = ${YEAR}`,
      );
    },
  },
  // Copilot 4533998895: the year's only event came from summer_camp_events, the lifecycle adopted
  // it, and an admin renamed it. Neither backfill source may write it back. Runs a backfill while
  // building, so it stays last: earlier scenarios are already lifecycle-owned by then.
  summerBackedAdopted: {
    years: 1,
    skipped: { camp_years: { lifecycleOwned: 1 }, summer_camp_events: { lifecycleOwned: 1 } },
    build: async (orgId) => {
      const summerId = randomUUID();
      await sql()`INSERT INTO public.summer_camp_events (id, org_id, name, year, start_date, end_date, is_active)
        VALUES (${summerId}, ${orgId}, 'Work weekend', ${YEAR}, ${`${YEAR}-06-12`}, ${`${YEAR}-06-14`}, true)`;
      await backfillCanonicalEvents(sql(), true);
      await lifecycle.startCampYear(orgId, YEAR);
      if ((await mappedEventId(orgId, YEAR)) !== summerId)
        throw new Error("the lifecycle did not adopt the summer event");
      await updateOrgEvent(ctx(orgId), summerId, { name: "Renamed by an admin" });
    },
  },
};

describe.skipIf(!client)("backfill reruns never write a lifecycle-owned camp year (playa-0i3qp.11.5.6)", () => {
  const orgByScenario = new Map<string, string>();

  beforeAll(async () => {
    for (const [label, scenario] of Object.entries(scenarios)) {
      const orgId = randomUUID();
      await sql()`INSERT INTO public.organizations (id, name, slug)
        VALUES (${orgId}, ${`Rerun ${label}`}, ${`rerun-${orgId}`})`;
      await scenario.build(orgId);
      orgByScenario.set(label, orgId);
    }
  });

  afterAll(async () => {
    await client?.end();
  });

  /** The events of legacy years inserted directly, which the backfill maps and owns. */
  function legacyEventIds() {
    return [...orgByScenario].flatMap(([label, orgId]) =>
      (scenarios[label]?.legacyYears ?? []).map((year) => campYearEventId(orgId, year)),
    );
  }

  it("the lifecycle stamps every mapping it writes as lifecycle-owned", async () => {
    const orgIds = [...orgByScenario.values()];
    const rows = await sql()<{ owner: string }[]>`
      SELECT owner FROM public.event_migration_mappings
       WHERE source_table = 'camp_years' AND org_id = ANY(${orgIds}::uuid[])
         AND (target_event_id = ANY(${legacyEventIds()}::uuid[])) IS NOT TRUE`;
    const expected = Object.values(scenarios).reduce((sum, scenario) => sum + scenario.years, 0);
    expect(rows).toHaveLength(expected);
    expect(new Set(rows.map((row) => row.owner))).toEqual(new Set(["lifecycle"]));
  });

  it("leaves every event, provenance and mapping row byte-identical across two runs", async () => {
    const orgIds = [...orgByScenario.values()];
    const legacy = legacyEventIds();
    const before = await snapshot(orgIds, legacy);

    const first = await backfillCanonicalEvents(sql(), true);
    const second = await backfillCanonicalEvents(sql(), true);

    expect(await snapshot(orgIds, legacy)).toEqual(before);
    for (const [label, orgId] of orgByScenario) {
      const owned = scenarios[label]?.skipped ?? { camp_years: { lifecycleOwned: scenarios[label]?.years } };
      expect(first.byOrg[orgId]?.skipped, label).toEqual(owned);
      expect(second.byOrg[orgId]?.skipped, label).toEqual(owned);
    }
  });

  it("a lessons save keeps the fingerprint of a source-changed mapping", async () => {
    const orgId = randomUUID();
    await sql()`INSERT INTO public.organizations (id, name, slug) VALUES (${orgId}, 'Rerun changed', ${`rerun-${orgId}`})`;
    await lifecycle.startCampYear(orgId, YEAR);
    // A mapping a backfill run recorded as changed after the lifecycle mapped it.
    await sql()`UPDATE public.event_migration_mappings
      SET status = 'unresolved', blocking_reason = 'camp_year_source_changed_after_lifecycle_mapping',
          source_fingerprint = 'recorded-before-the-edit'
      WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(YEAR)}`;

    await lifecycle.saveCampYearLessons(orgId, YEAR, "Autosaved");

    const [row] = await sql()<{ source_fingerprint: string; blocking_reason: string }[]>`
      SELECT source_fingerprint, blocking_reason FROM public.event_migration_mappings
       WHERE source_table = 'camp_years' AND org_id = ${orgId} AND source_key = ${String(YEAR)}`;
    expect(row).toEqual({
      source_fingerprint: "recorded-before-the-edit",
      blocking_reason: "camp_year_source_changed_after_lifecycle_mapping",
    });
  });
});
