// @vitest-environment node

/**
 * Volunteer registration against real Postgres locks (playa-0i3qp.4): two registrations racing
 * for the last seat end confirmed + waitlisted, a cancellation keeps checklist completions, one
 * volunteer's registrations in two events stay independent, and a volunteer's own writes racing
 * an organizer decision or each other never deadlock.
 *
 * Runs only when DATABASE_URL points at an isolated local Supabase database (localhost). The
 * functions under test use `dbAdmin`, which connects with the same DATABASE_URL, so a remote URL
 * is never used: the suite is skipped instead.
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

const databaseUrl = process.env.DATABASE_URL;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
const client = databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  org: randomUUID(),
  ada: randomUUID(),
  bo: randomUUID(),
  fullEvent: randomUUID(),
  checklistEvent: randomUUID(),
  otherEvent: randomUUID(),
  approvalEvent: randomUUID(),
  raceEvent: randomUUID(),
  requirement: randomUUID(),
  raceRequirement: randomUUID(),
};
const RACE_ROUNDS = 8;
const volunteers = [ids.ada, ids.bo];

const { cancelEventRegistration, registerForEvent } = await import("./event-registration");
const { completeEventChecklistItem } = await import("./event-checklist");
const { decideEventParticipation } = await import("./event-participation-status");

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function statusOf(eventId: string, profileId: string) {
  const rows = await sql()<{ status: string }[]>`
    SELECT status FROM public.event_participations
    WHERE org_id = ${ids.org} AND event_id = ${eventId} AND profile_id = ${profileId}`;
  return rows[0]?.status;
}

describe.skipIf(!process.env.DATABASE_URL || !client)("volunteer registration — isolated local Supabase", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Registration Camp', ${`reg-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.ada}, ${`reg-${ids.ada}@events.invalid`}),
        (${ids.bo}, ${`reg-${ids.bo}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.ada}, ${ids.org}, ${ids.ada}, ${ids.ada.slice(0, 12)}, 'member', 'active'),
        (${ids.bo}, ${ids.org}, ${ids.bo}, ${ids.bo.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, registration_mode, capacity, published_at) VALUES
        (${ids.fullEvent}, ${ids.org}, 'one-seat', 'One Seat', 'published', '2036-07-01', '2036-07-02', 'UTC', 'open', 1, now()),
        (${ids.checklistEvent}, ${ids.org}, 'checklist', 'Checklist', 'published', '2036-08-01', '2036-08-02', 'UTC', 'open', NULL, now()),
        (${ids.otherEvent}, ${ids.org}, 'other', 'Other', 'published', '2036-09-01', '2036-09-02', 'UTC', 'approval', NULL, now()),
        (${ids.approvalEvent}, ${ids.org}, 'approval-seats', 'Approval Seats', 'published', '2036-10-01', '2036-10-02', 'UTC', 'approval', 5, now()),
        (${ids.raceEvent}, ${ids.org}, 'race', 'Race', 'published', '2036-11-01', '2036-11-02', 'UTC', 'open', NULL, now())`;
      await tx`INSERT INTO public.event_requirements (id, org_id, event_id, title, completion_mode) VALUES
        (${ids.requirement}, ${ids.org}, ${ids.checklistEvent}, 'Read the survival guide', 'self_attest'),
        (${ids.raceRequirement}, ${ids.org}, ${ids.raceEvent}, 'Pack water', 'self_attest')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_requirement_completions WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_requirements WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profile_edit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN ${tx(volunteers)}`;
    });
    await client.end();
  });

  it("two volunteers racing for the last seat end one confirmed and one waitlisted", async () => {
    const results = await Promise.all(
      volunteers.map((profileId) => registerForEvent({ orgId: ids.org, profileId, eventId: ids.fullEvent })),
    );

    expect(results.map((result) => result.status).sort()).toEqual(["confirmed", "waitlisted"]);
    const [count] = await sql()<{ confirmed: number }[]>`
      SELECT count(*)::int AS confirmed FROM public.event_participations
      WHERE org_id = ${ids.org} AND event_id = ${ids.fullEvent} AND status = 'confirmed'`;
    expect(count?.confirmed).toBe(1);

    const profiles = await sql()<{ role: string; status: string }[]>`
      SELECT role, status FROM public.profiles WHERE org_id = ${ids.org}`;
    expect(profiles.every((profile) => profile.role === "member" && profile.status === "active")).toBe(true);
  });

  it("cancelling keeps the participation row and its checklist completion", async () => {
    const target = { orgId: ids.org, profileId: ids.ada, eventId: ids.checklistEvent };
    await expect(registerForEvent(target)).resolves.toMatchObject({ status: "confirmed" });
    await completeEventChecklistItem({ ...target, requirementId: ids.requirement, requirementVersion: 1 });

    await expect(cancelEventRegistration(target)).resolves.toMatchObject({ status: "cancelled", changed: true });
    await expect(cancelEventRegistration(target)).resolves.toMatchObject({ status: "cancelled", changed: false });

    expect(await statusOf(ids.checklistEvent, ids.ada)).toBe("cancelled");
    const completions = await sql()<{ completed_by_profile_id: string; requirement_version: number }[]>`
      SELECT completed_by_profile_id, requirement_version FROM public.event_requirement_completions
      WHERE org_id = ${ids.org} AND event_id = ${ids.checklistEvent} AND profile_id = ${ids.ada}`;
    expect(completions).toEqual([{ completed_by_profile_id: ids.ada, requirement_version: 1 }]);

    await expect(registerForEvent(target)).resolves.toMatchObject({ status: "confirmed", changed: true });
  });

  it("one volunteer's registrations in two events stay independent", async () => {
    const inOther = { orgId: ids.org, profileId: ids.bo, eventId: ids.otherEvent };
    const inChecklist = { orgId: ids.org, profileId: ids.bo, eventId: ids.checklistEvent };

    await expect(registerForEvent(inOther)).resolves.toMatchObject({ status: "pending" });
    await expect(registerForEvent(inChecklist)).resolves.toMatchObject({ status: "confirmed" });
    await cancelEventRegistration(inChecklist);

    expect(await statusOf(ids.otherEvent, ids.bo)).toBe("pending");
    expect(await statusOf(ids.checklistEvent, ids.bo)).toBe("cancelled");
    // The seat race above is untouched by Bo's later writes.
    expect(await statusOf(ids.fullEvent, ids.bo)).toMatch(/^(confirmed|waitlisted)$/);
  });

  it("a volunteer registering again while an organizer confirms them never deadlocks", async () => {
    const target = { orgId: ids.org, profileId: ids.ada, eventId: ids.approvalEvent };
    const registered = await registerForEvent(target);
    expect(registered.status).toBe("pending");

    for (let round = 0; round < RACE_ROUNDS; round++) {
      await sql()`UPDATE public.event_participations SET status = 'pending'
        WHERE org_id = ${ids.org} AND id = ${registered.participationId}`;
      const [again, decided] = await Promise.allSettled([
        registerForEvent(target),
        decideEventParticipation({
          orgId: ids.org,
          eventId: ids.approvalEvent,
          participationId: registered.participationId,
          decision: "confirmed",
          editorProfileId: ids.bo,
        }),
      ]);
      expect(again.status).toBe("fulfilled");
      expect(decided.status).toBe("fulfilled");
      expect(await statusOf(ids.approvalEvent, ids.ada)).toBe("confirmed");
    }
  });

  it("checking a checklist item while cancelling the same registration never deadlocks", async () => {
    const target = { orgId: ids.org, profileId: ids.bo, eventId: ids.raceEvent };
    await expect(registerForEvent(target)).resolves.toMatchObject({ status: "confirmed" });

    for (let round = 0; round < RACE_ROUNDS; round++) {
      await sql()`UPDATE public.event_participations SET status = 'confirmed'
        WHERE org_id = ${ids.org} AND event_id = ${ids.raceEvent} AND profile_id = ${ids.bo}`;
      const [completed, cancelled] = await Promise.allSettled([
        completeEventChecklistItem({ ...target, requirementId: ids.raceRequirement, requirementVersion: 1 }),
        cancelEventRegistration(target),
      ]);
      expect(cancelled.status).toBe("fulfilled");
      // The completion either lands before the cancel or is refused after it; never a lock cycle.
      if (completed.status === "rejected") {
        expect(String(completed.reason)).toMatch(/Register for this event/);
      }
    }
  });
});
