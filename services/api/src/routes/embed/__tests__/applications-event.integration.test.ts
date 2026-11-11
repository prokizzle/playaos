// @vitest-environment node

/**
 * An embed submission lands in the scope event-resolved lists read (ADR-132, playa-0i3qp.11.3.7):
 * the active year's single event gets event_id, a year with no event stays annual. Runs only
 * against an isolated local Supabase database: set REQUIRE_APPLICATION_EVENT_TESTS=1.
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const ids = { eventOrg: randomUUID(), annualOrg: randomUUID(), event: randomUUID(), referrer: randomUUID() };
const REFERRAL_CODE = `ref-${ids.referrer.slice(0, 8)}`;

const { listApplications } = await import("@playa-os/db");
const { embedApplications } = await import("../applications");

function submit(orgId: string, email: string, extra: Record<string, unknown> = {}) {
  campKeyOrg.id = orgId;
  return embedApplications.request("/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-camp-key": "camp_test_key" },
    body: JSON.stringify({ first_name: "Ada", last_name: "Applicant", email, agrees_to_principles: true, ...extra }),
  });
}

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the holder");
}

describe.skipIf(!client)("embed application submit then list — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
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
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.referrer}, ${ids.eventOrg}, ${REFERRAL_CODE}, 'member', 'active')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.eventOrg, ids.annualOrg];
    await withLegacyAnnualSeed(client, async (tx) => {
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

  it("a referred submit and the referrer's registration do not deadlock (playa-0i3qp.11.2.39 PR3b-B review)", async () => {
    // The holder plays the referrer's registerForEvent: the profile FOR UPDATE, then the event FOR
    // UPDATE. The submit must wait on the referrer before it takes the event FOR SHARE. Taken the
    // other way round (event, then the referred_by foreign key's KEY SHARE late), the two closed a
    // cycle and Postgres aborted one of them (40P01).
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      await holder`SET LOCAL lock_timeout = '3s'`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.referrer} FOR UPDATE`;

      const submitted = Promise.resolve(
        submit(ids.eventOrg, `referred-${ids.referrer}@apply.invalid`, {
          referral_code: REFERRAL_CODE,
        }),
      );
      submitted.catch(() => undefined);
      await waitForBlockedBy(pid);

      // The submit holds no event lock yet, so the registration's event lock is granted at once.
      await expect(holder`SELECT id FROM public.events WHERE id = ${ids.event} FOR UPDATE`).resolves.toHaveLength(1);
      await holder`COMMIT`;

      const res = await submitted;
      expect(res.status).toBe(201);
      const { applicationId } = (await res.json()) as { applicationId: string };
      const [row] = await sql()<{ referred_by_user_id: string | null }[]>`
        SELECT referred_by_user_id FROM public.applications WHERE id = ${applicationId}`;
      expect(row?.referred_by_user_id).toBe(ids.referrer);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
