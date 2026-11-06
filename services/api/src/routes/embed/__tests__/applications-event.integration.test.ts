// @vitest-environment node

/**
 * An embed submission lands in the scope event-resolved lists read (ADR-132, playa-0i3qp.11.3.7):
 * the active year's single event gets event_id, a year with no event stays annual. Runs only
 * against an isolated local Supabase database: set REQUIRE_APPLICATION_EVENT_TESTS=1.
 */
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
const campKeyOrg = vi.hoisted(() => ({ id: "" }));
vi.mock("@playa-os/portal-infra/embed/camp-key", () => ({ resolveCampKey: async () => campKeyOrg.id }));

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

const ids = { eventOrg: randomUUID(), annualOrg: randomUUID(), event: randomUUID() };

const { listApplications } = await import("@playa-os/db");
const { embedApplications } = await import("../applications");

function submit(orgId: string, email: string) {
  campKeyOrg.id = orgId;
  return embedApplications.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-camp-key": "camp_test_key" },
    body: JSON.stringify({ first_name: "Ada", last_name: "Applicant", email, agrees_to_principles: true }),
  });
}

describe.skipIf(!client)("embed application submit then list — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const [id, year] of [
        [ids.eventOrg, 2043],
        [ids.annualOrg, 2044],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${id}, 'Apply Camp', ${`apply-${id}`})`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${id}, ${year}, 'active')`;
      }
      // Published: applicants cannot apply to a draft (ADR-128), and publishing needs dates and a timezone.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${ids.event}, ${ids.eventOrg}, 'burn-2043', 'Burn 2043', 'published', '2043-08-25', '2043-09-01', 'America/Los_Angeles')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.eventOrg, ids.annualOrg];
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.public_application_submission_receipts WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.applications WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.profiles WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.events WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.camp_years WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.organizations WHERE id IN ${tx(orgs)}`;
    });
    await client.end();
  });

  it("a submission in a single-event year is listed under that event", async () => {
    const res = await submit(ids.eventOrg, `event-${ids.event}@apply.invalid`);
    expect(res.status).toBe(201);
    const { applicationId } = (await res.json()) as { applicationId: string };

    const listed = await listApplications(ids.eventOrg, { eventId: ids.event });
    expect(listed.map((app) => app.id)).toEqual([applicationId]);
    expect(listed[0]).toMatchObject({ eventId: ids.event, year: 2043 });
  });

  it("a submission in a year with no event stays on the annual path", async () => {
    const res = await submit(ids.annualOrg, `annual-${ids.annualOrg}@apply.invalid`);
    expect(res.status).toBe(201);
    const { applicationId } = (await res.json()) as { applicationId: string };

    const listed = await listApplications(ids.annualOrg, { year: 2044 });
    expect(listed.map((app) => app.id)).toEqual([applicationId]);
    expect(listed[0]).toMatchObject({ eventId: null, year: 2044 });
  });
});
