// @vitest-environment node

/**
 * A member's portal application lands in the scope event-resolved lists read (ADR-132,
 * playa-0i3qp.11.3.7): the active year's single event gets event_id, a year with no event stays
 * annual. Runs only against an isolated local Supabase database: set
 * REQUIRE_APPLICATION_EVENT_TESTS=1.
 */
import type { NextRequest } from "next/server";

import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
const authUser = vi.hoisted(() => ({ id: "", orgId: "" }));
vi.mock("@playa-os/portal-infra/api/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-infra/api/auth")>()),
  getAuthenticatedUser: async () => ({
    user: { id: authUser.id, orgId: authUser.orgId, role: "applicant", email: "a@apply.invalid" },
    error: null,
  }),
}));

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
  eventMember: randomUUID(),
  annualMember: randomUUID(),
};

const { listApplications } = await import("@playa-os/db");
const { POST } = await import("./route");

const application = {
  firstName: "Ada",
  lastName: "Applicant",
  phone: "5551234567",
  howHeard: "friend",
  burningManBefore: "no",
  shelterType: "shiftpod_tent",
  ticketStatus: "have_ticket",
  buildAvailable: false,
  strikeAvailable: false,
  aboutYourself: "I have been dreaming about joining this camp for many years now, truly.",
  agreesToPrinciples: true,
};

async function submit(orgId: string, userId: string) {
  authUser.id = userId;
  authUser.orgId = orgId;
  const res = await POST(
    new Request("http://localhost/api/member/application", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer test" },
      body: JSON.stringify(application),
    }) as unknown as NextRequest,
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { applicationId: string }).applicationId;
}

describe.skipIf(!client)("portal application submit then list — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const [orgId, year, member] of [
        [ids.eventOrg, 2045, ids.eventMember],
        [ids.annualOrg, 2046, ids.annualMember],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${orgId}, 'Apply Camp', ${`apply-${orgId}`})`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${orgId}, ${year}, 'active')`;
        await tx`INSERT INTO auth.users (id, email) VALUES (${member}, ${`apply-${member}@apply.invalid`})`;
        await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name, email)
          VALUES (${member}, ${orgId}, ${member}, ${member.slice(0, 12)}, 'applicant', 'registered', 'Ada', '',
            ${`apply-${member}@apply.invalid`})`;
      }
      // Published: applicants cannot apply to a draft (ADR-128), and publishing needs dates and a timezone.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${ids.event}, ${ids.eventOrg}, 'burn-2045', 'Burn 2045', 'published', '2045-08-25', '2045-09-01', 'America/Los_Angeles')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.eventOrg, ids.annualOrg];
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.applications WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.events WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
      await tx`DELETE FROM auth.users WHERE id IN ${tx([ids.eventMember, ids.annualMember])}`;
    });
    await client.end();
  });

  it("a submission in a single-event year is listed under that event", async () => {
    const applicationId = await submit(ids.eventOrg, ids.eventMember);
    const listed = await listApplications(ids.eventOrg, { eventId: ids.event });
    expect(listed.map((app) => app.id)).toEqual([applicationId]);
    expect(listed[0]).toMatchObject({ eventId: ids.event, year: 2045, status: "pending" });
  });

  it("a submission in a year with no event stays on the annual path", async () => {
    const applicationId = await submit(ids.annualOrg, ids.annualMember);
    const listed = await listApplications(ids.annualOrg, { year: 2046 });
    expect(listed.map((app) => app.id)).toEqual([applicationId]);
    expect(listed[0]).toMatchObject({ eventId: null, year: 2046, status: "pending" });
  });
});
