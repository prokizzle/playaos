// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { backfillEventOperations } from "../../../../scripts/backfill-event-operations";
import { preflightCanonicalEventBackfill } from "../../../../scripts/preflight-canonical-event-backfill";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_CANONICAL_EVENT_PREFLIGHT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_CANONICAL_EVENT_PREFLIGHT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 1, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  user: randomUUID(),
  application: randomUUID(),
};
/**
 * Unresolved mappings for the fixture org only. The preflight scans every org, so on a stack where
 * other suites already ran, the run-wide cutover counts their rows too (playa-0i3qp.11.80).
 */
const unresolvedForFixture = (report: { byOrg: Record<string, { unresolvedMappings: number }> }) =>
  report.byOrg[ids.org]?.unresolvedMappings ?? 0;

const year = 2037;

describe.skipIf(!client)("canonical event preflight", () => {
  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.user}`;
    });
    await client.end();
  });

  it("blocks missing provenance, rolls back safely and resumes a partially applied migration", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");

    const clean = await preflightCanonicalEventBackfill(client);
    expect(unresolvedForFixture(clean)).toBe(0);

    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Preflight Fixture', ${`event-preflight-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email)
        VALUES (${ids.user}, ${`preflight-${ids.user}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, decision)
        VALUES (${ids.application}, ${ids.org}, ${ids.user}, ${year}, 'approved')`;
    });

    const blocked = await preflightCanonicalEventBackfill(client);
    expect(blocked.cutover.ready).toBe(false);
    expect(unresolvedForFixture(blocked)).toBeGreaterThan(0);
    expect(blocked.byOrg[ids.org]?.blockers).toContainEqual({
      sourceTable: "applications",
      sourceKey: ids.application,
      orgId: ids.org,
      reason: "camp_year_event_mapping_missing_or_unresolved",
    });
    expect(await client`SELECT id FROM public.events WHERE org_id = ${ids.org}`).toEqual([]);
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.application}`).toEqual([
      { event_id: null },
    ]);
    expect(await client`SELECT source_table FROM public.event_migration_mappings WHERE org_id = ${ids.org}`).toEqual(
      [],
    );

    await withLegacyAnnualSeed(
      client,
      (tx) => tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${year}, 'finalized')`,
    );

    const nestedDryRun = await client.begin(async (tx) => {
      await tx`UPDATE public.organizations SET name = 'Caller transaction write' WHERE id = ${ids.org}`;
      const report = await backfillCanonicalEvents(tx, false);
      expect(unresolvedForFixture(report)).toBe(0);
      expect(await tx`SELECT id FROM public.events WHERE org_id = ${ids.org}`).toEqual([]);
      expect(await tx`SELECT source_table FROM public.event_migration_mappings WHERE org_id = ${ids.org}`).toEqual([]);
      return report;
    });
    expect(unresolvedForFixture(nestedDryRun)).toBe(0);
    expect(await client`SELECT name FROM public.organizations WHERE id = ${ids.org}`).toEqual([
      { name: "Caller transaction write" },
    ]);
    expect(await client`SELECT id FROM public.events WHERE org_id = ${ids.org}`).toEqual([]);
    expect(await client`SELECT source_table FROM public.event_migration_mappings WHERE org_id = ${ids.org}`).toEqual(
      [],
    );

    const populatedClean = await preflightCanonicalEventBackfill(client);
    expect(unresolvedForFixture(populatedClean)).toBe(0);
    expect(await client`SELECT id FROM public.events WHERE org_id = ${ids.org}`).toEqual([]);
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.application}`).toEqual([
      { event_id: null },
    ]);

    await backfillCanonicalEvents(client, true);
    const partialEvent = await client`SELECT id FROM public.events WHERE org_id = ${ids.org}`;
    expect(partialEvent).toHaveLength(1);

    const recovered = await preflightCanonicalEventBackfill(client);
    expect(recovered.byOrg[ids.org]).toBeUndefined();
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.application}`).toEqual([
      { event_id: null },
    ]);

    await backfillEventOperations(client, true);
    const resumed = await preflightCanonicalEventBackfill(client);
    expect(resumed.byOrg[ids.org]).toBeUndefined();
    expect(await client`SELECT event_id FROM public.applications WHERE id = ${ids.application}`).toEqual([
      { event_id: partialEvent[0]?.id },
    ]);
    expect(
      await client`SELECT count(*)::int AS count FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'applications' AND source_key = ${ids.application}`,
    ).toEqual([{ count: 1 }]);
  }, 60_000);
});
