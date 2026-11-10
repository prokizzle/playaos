// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../email/client", () => ({
  sendBulkEmails: vi.fn().mockResolvedValue(undefined),
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

/**
 * Interviewer auto-assignment on an isolated local Postgres, as the privileged role with no JWT
 * claims, which is how every server path runs (playa-0i3qp.11.2.41).
 *
 * The SQL function `get_next_interviewer()` filtered on `current_org_id()`. Without the claim it
 * returned NULL, so an invite with no interviewer failed with "No active interviewers available".
 * `selectNextInterviewer` takes the org as an argument and counts load in the application's own
 * event.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { transitionApplicationForOrg } = await import("./transition");
const { selectNextInterviewer } = await import("./next-interviewer");

const YEAR = 2039;
// Fixed ids so the tiebreak (lowest profile id) is predictable: busy < idle < otherOrg.
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  busy: "00000000-0000-4000-8000-0000000000a1",
  idle: "00000000-0000-4000-8000-0000000000a2",
  otherOrgAdmin: "00000000-0000-4000-8000-000000000001",
  applicant: randomUUID(),
  busyApplicant: randomUUID(),
  otherEventApplicants: [randomUUID(), randomUUID()],
  application: randomUUID(),
  busyApplication: randomUUID(),
  otherEventApplications: [randomUUID(), randomUUID()],
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

describe.skipIf(!enabled)("interviewer auto-assignment without JWT claims (playa-0i3qp.11.2.41)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      for (const [org, slug] of [
        [ids.org, "next-interviewer"],
        [ids.otherOrg, "next-interviewer-other"],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug, preset)
          VALUES (${org}, 'Next Interviewer Camp', ${`${slug}-${org}`}, 'theme_camp')`;
      }
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.busy}, ${ids.org}, ${ids.busy.slice(-8)}, 'admin', 'active'),
        (${ids.idle}, ${ids.org}, ${ids.idle.slice(-8)}, 'admin', 'active'),
        (${ids.otherOrgAdmin}, ${ids.otherOrg}, ${ids.otherOrgAdmin.slice(-8)}, 'admin', 'active'),
        (${ids.applicant}, ${ids.org}, ${ids.applicant.slice(0, 8)}, 'applicant', 'pending'),
        (${ids.busyApplicant}, ${ids.org}, ${ids.busyApplicant.slice(0, 8)}, 'applicant', 'invite_sent'),
        (${ids.otherEventApplicants[0]}, ${ids.org}, ${ids.otherEventApplicants[0].slice(0, 8)}, 'applicant', 'invite_sent'),
        (${ids.otherEventApplicants[1]}, ${ids.org}, ${ids.otherEventApplicants[1].slice(0, 8)}, 'applicant', 'interview_scheduled')`;
      for (const [event, slug] of [
        [ids.event, "next-interviewer"],
        [ids.otherEvent, "next-interviewer-other"],
      ] as const) {
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
          VALUES (${event}, ${ids.org}, ${slug}, 'Next Interviewer', 'published',
            ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
      }
      // In this event, `busy` has one pending invite and `idle` none. In the other event, `idle` has
      // two, which must not count here.
      await tx`INSERT INTO public.applications
          (id, org_id, user_id, year, event_id, status, agrees_to_principles, assigned_interviewer_id) VALUES
        (${ids.application}, ${ids.org}, ${ids.applicant}, ${YEAR}, ${ids.event}, 'pending', true, NULL),
        (${ids.busyApplication}, ${ids.org}, ${ids.busyApplicant}, ${YEAR}, ${ids.event}, 'invite_sent', true, ${ids.busy}),
        (${ids.otherEventApplications[0]}, ${ids.org}, ${ids.otherEventApplicants[0]}, ${YEAR}, ${ids.otherEvent}, 'invite_sent', true, ${ids.idle}),
        (${ids.otherEventApplications[1]}, ${ids.org}, ${ids.otherEventApplicants[1]}, ${YEAR}, ${ids.otherEvent}, 'interview_scheduled', true, ${ids.idle})`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.applications SET status = 'pending', assigned_interviewer_id = NULL, reviewed_at = NULL
        WHERE id = ${ids.application}`;
      await tx`UPDATE public.profiles SET status = 'pending' WHERE id = ${ids.applicant}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      for (const org of [ids.org, ids.otherOrg]) {
        await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${org}`;
        await tx`DELETE FROM public.applications WHERE org_id = ${org}`;
        await tx`DELETE FROM public.events WHERE org_id = ${org}`;
        await tx`DELETE FROM public.profiles WHERE org_id = ${org}`;
        await tx`DELETE FROM public.organizations WHERE id = ${org}`;
      }
    });
    await client.end();
  });

  it("picks the org's least-loaded admin in the application's event, never another org's", async () => {
    if (!db) throw new Error("no database");

    // `otherOrgAdmin` has the lowest id and no load; `idle` is busier in another event.
    expect(await selectNextInterviewer(db, ids.org, { eventId: ids.event, year: YEAR })).toBe(ids.idle);
  });

  it("auto-assigns on an invite transition run as the privileged role", async () => {
    if (!db) throw new Error("no database");

    // Act
    const result = await transitionApplicationForOrg({
      db,
      orgId: ids.org,
      applicationId: ids.application,
      to: "invite_sent",
      actorProfileId: ids.busy,
    });

    // Assert: before playa-0i3qp.11.2.41 this failed with "No active interviewers available".
    expect(result).toMatchObject({ ok: true, value: { status: "invite_sent" } });
    const [row] = await sql()<{ assigned_interviewer_id: string | null }[]>`
      SELECT assigned_interviewer_id FROM public.applications WHERE id = ${ids.application}`;
    expect(row?.assigned_interviewer_id).toBe(ids.idle);
  });
});
