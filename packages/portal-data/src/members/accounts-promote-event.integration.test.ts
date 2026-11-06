// @vitest-environment node

/**
 * promoteToActive keeps an application in its event and creates a missing one in the scope
 * event-resolved lists read (ADR-132, playa-0i3qp.11.3.7). Runs only against an isolated local
 * Supabase database: set REQUIRE_APPLICATION_EVENT_TESTS=1.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_APPLICATION_EVENT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_APPLICATION_EVENT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  eventOrg: randomUUID(),
  annualOrg: randomUUID(),
  event: randomUUID(),
  applied: randomUUID(),
  unapplied: randomUUID(),
  annualMember: randomUUID(),
};
const members = [ids.applied, ids.unapplied, ids.annualMember];

const { listApplications } = await import("@playa-os/db");
const { promoteToActive } = await import("./accounts-promote-to-active");

describe.skipIf(!client)("promoteToActive submit then list — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const [orgId, year] of [
        [ids.eventOrg, 2047],
        [ids.annualOrg, 2048],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${orgId}, 'Promote Camp', ${`promote-${orgId}`})`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${orgId}, ${year}, 'active')`;
      }
      for (const [id, orgId] of [
        [ids.applied, ids.eventOrg],
        [ids.unapplied, ids.eventOrg],
        [ids.annualMember, ids.annualOrg],
      ] as const) {
        await tx`INSERT INTO auth.users (id, email) VALUES (${id}, ${`promote-${id}@apply.invalid`})`;
        await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name, email)
          VALUES (${id}, ${orgId}, ${id}, ${id.slice(0, 12)}, 'applicant', 'registered', 'Ada', '',
            ${`promote-${id}@apply.invalid`})`;
      }
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date)
        VALUES (${ids.event}, ${ids.eventOrg}, 'burn-2047', 'Burn 2047', 'draft', '2047-08-25')`;
      await tx`INSERT INTO public.applications (org_id, user_id, year, event_id, status)
        VALUES (${ids.eventOrg}, ${ids.applied}, 2047, ${ids.event}, 'draft')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.eventOrg, ids.annualOrg];
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.member_camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.applications WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.events WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
      await tx`DELETE FROM auth.users WHERE id IN ${tx(members)}`;
    });
    await client.end();
  });

  it("approves the existing event application in place and creates the missing one in that event", async () => {
    expect(await promoteToActive(ids.eventOrg, [ids.applied, ids.unapplied])).toEqual({ promoted: 2 });
    const listed = await listApplications(ids.eventOrg, { eventId: ids.event });
    expect(listed.map((app) => app.userId).sort()).toEqual([ids.applied, ids.unapplied].sort());
    expect(listed.every((app) => app.status === "approved" && app.eventId === ids.event)).toBe(true);
    if (!client) throw new Error("no database");
    const all = await client`SELECT 1 FROM public.applications WHERE org_id = ${ids.eventOrg}`;
    expect(all).toHaveLength(2);
  });

  it("creates an annual application in a year with no event", async () => {
    expect(await promoteToActive(ids.annualOrg, [ids.annualMember])).toEqual({ promoted: 1 });
    const listed = await listApplications(ids.annualOrg, { year: 2048 });
    expect(listed).toEqual([expect.objectContaining({ userId: ids.annualMember, eventId: null, status: "approved" })]);
  });
});
