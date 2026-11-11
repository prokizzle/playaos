// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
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
 * Lock order of an application transition against participation confirmation, on an isolated local
 * Postgres (playa-0i3qp.11.2.34, context/knowledge/patterns/event-row-lock-order.md).
 *
 * Confirmation holds the org FOR UPDATE, then locks the event FOR UPDATE. A transition reads the
 * application's event FOR SHARE (the archived-event check, ADR-128/132), so it must reach the org
 * before the event:
 * - R-approve: an approval takes the org FOR UPDATE for its capacity gate. Checking the event
 *   first held the event SHARE while it waited for the org.
 * - R-waitlist: any other transition takes the org FOR KEY SHARE first. Before, it reached the
 *   org late, through the audit INSERT's org foreign key, with the event SHARE already held.
 * - R-tags: an annotation write locks the application row before the event. Before, it held the
 *   event SHARE while it waited for an application row that a transition held; the transition
 *   waited for the applicant profile, which registration held while it waited for the event
 *   FOR UPDATE.
 *
 * Each case holds confirmation's first lock (org FOR UPDATE), waits until the transition is
 * blocked, then takes confirmation's next lock (event FOR UPDATE) under a 3s lock_timeout. With the
 * old order that lock closes a cycle and Postgres aborts one side with 40P01.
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
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 6, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { transitionApplicationForOrg } = await import("./transition");
const { setTags } = await import("./annotations");
const { lockApplicationForEventWrite } = await import("./event-write-lock");
const { assertEventWritable } = await import("../org/event-writable");

const YEAR = 2037;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  approvee: randomUUID(),
  waitlistee: randomUUID(),
  approveApplication: randomUUID(),
  waitlistApplication: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once another backend is blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Transition never blocked on the confirmation's org lock");
}

function transition(applicationId: string, to: "approved" | "waitlisted") {
  if (!db) throw new Error("no database");
  return transitionApplicationForOrg({ db, orgId: ids.org, applicationId, to, actorProfileId: ids.admin });
}

/**
 * Play confirmation against `run`: hold the org FOR UPDATE, let the transition queue behind it,
 * then lock the event FOR UPDATE. Resolves with the transition's result.
 */
async function raceConfirmation(run: () => ReturnType<typeof transition>) {
  let result: ReturnType<typeof transition> | undefined;
  await sql().begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`SET LOCAL lock_timeout = '3s'`;
    await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
    result = run();
    result.catch(() => undefined);
    await waitForBlockedBy(pid);
    // The transition is queued on the org and holds no event lock, so this is granted at once.
    await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
  });
  return result;
}

/**
 * The tag write of services/api `withWritableApplicationEvent`: org and application row, then the
 * event FOR SHARE, then the tags UPDATE, on one transaction.
 */
function tagWrite(applicationId: string) {
  if (!db) throw new Error("no database");
  return db.transaction(async (tx) => {
    const application = await lockApplicationForEventWrite(tx, ids.org, applicationId);
    if (application) await assertEventWritable(tx, ids.org, application.eventId);
    return setTags({ db: tx, orgId: ids.org, applicationId, tags: ["lock-order"] });
  });
}

async function status(applicationId: string): Promise<string | null> {
  const [row] = await sql()<{ status: string | null }[]>`
    SELECT status FROM public.applications WHERE id = ${applicationId}`;
  return row?.status ?? null;
}

describe.skipIf(!enabled)(
  "application transition lock order vs participation confirmation (playa-0i3qp.11.2.34)",
  () => {
    beforeAll(async () => {
      await sql().begin(async (tx) => {
        await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Transition Lock Camp', ${`transition-lock-${ids.org}`}, 'theme_camp')`;
        for (const [id, role] of [
          [ids.admin, "admin"],
          [ids.approvee, "applicant"],
          [ids.waitlistee, "applicant"],
        ] as const) {
          await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, ${role}, ${role === "admin" ? "active" : "interviewed"})`;
        }
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'transition-lock', 'Transition Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp')`;
        await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles) VALUES
        (${ids.approveApplication}, ${ids.org}, ${ids.approvee}, ${YEAR}, ${ids.event}, 'interviewed', true),
        (${ids.waitlistApplication}, ${ids.org}, ${ids.waitlistee}, ${YEAR}, ${ids.event}, 'interviewed', true)`;
      });
    });

    beforeEach(async () => {
      await withLegacyAnnualSeed(sql(), async (tx) => {
        await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
        await tx`UPDATE public.applications SET status = 'interviewed', decision = NULL, tags = '{}',
        decision_made_by_user_id = NULL, decision_made_at = NULL WHERE org_id = ${ids.org}`;
        await tx`UPDATE public.profiles SET status = 'interviewed', role = 'applicant'
        WHERE org_id = ${ids.org} AND id <> ${ids.admin}`;
      });
    });

    afterAll(async () => {
      if (!client) return;
      await withLegacyAnnualSeed(client, async (tx) => {
        await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      });
      await client.end();
    });

    it("R-approve: an approval reaches the org before the event, so confirmation is never deadlocked", async () => {
      // Act
      const result = await raceConfirmation(() => transition(ids.approveApplication, "approved"));

      // Assert
      expect(await result).toMatchObject({ ok: true, value: { status: "approved" } });
      expect(await status(ids.approveApplication)).toBe("approved");
    });

    it("R-waitlist: a waitlisting takes the org KEY SHARE first, so confirmation is never deadlocked", async () => {
      // Act
      const result = await raceConfirmation(() => transition(ids.waitlistApplication, "waitlisted"));

      // Assert
      expect(await result).toMatchObject({ ok: true, value: { status: "waitlisted" } });
      expect(await status(ids.waitlistApplication)).toBe("waitlisted");
    });
    it("R-tags: a tag write takes the application row before the event, so the transition-registration chain never closes a cycle", async () => {
      // Arrange: a transition holds the application row (its UPDATE).
      const transition = await sql().reserve();
      const registration = await sql().reserve();
      try {
        await transition`BEGIN`;
        await transition`SET LOCAL lock_timeout = '5s'`;
        const [{ pid: transitionPid }] = await transition<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await transition`UPDATE public.applications SET status = 'waitlisted' WHERE id = ${ids.approveApplication}`;

        // Act: the tag write queues behind the transition.
        const tags = tagWrite(ids.approveApplication);
        tags.catch(() => undefined);
        await waitForBlockedBy(transitionPid);

        // Registration holds the applicant profile; the transition queues behind it for the profile.
        await registration`BEGIN`;
        await registration`SET LOCAL lock_timeout = '3s'`;
        const [{ pid: registrationPid }] = await registration<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await registration`SELECT id FROM public.profiles WHERE id = ${ids.approvee} FOR UPDATE`;
        const profileUpdate = transition`UPDATE public.profiles SET status = status WHERE id = ${ids.approvee}`;
        profileUpdate.catch(() => undefined);
        await waitForBlockedBy(registrationPid);

        // Registration's next lock: the event FOR UPDATE. With the old order the tag write holds the
        // event SHARE here, so this closes tag -> transition -> registration -> tag (40P01).
        await registration`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
        await registration`COMMIT`;
        await profileUpdate;
        await transition`SELECT id FROM public.events WHERE id = ${ids.event} FOR SHARE`;
        await transition`COMMIT`;

        // Assert
        expect(await tags).toEqual({ ok: true, value: ["lock-order"] });
        expect(await status(ids.approveApplication)).toBe("waitlisted");
      } finally {
        await transition`ROLLBACK`.catch(() => undefined);
        await registration`ROLLBACK`.catch(() => undefined);
        transition.release();
        registration.release();
      }
    });
  },
);
