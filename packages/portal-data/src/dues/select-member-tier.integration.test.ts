// @vitest-environment node

/**
 * playa-0i3qp.11.2.25: a member's dues tier choice is written in the request's scope (ADR-132).
 * On an event it is the member's event_dues_preferences row, refused when the event is archived;
 * on the annual path it is profiles.selected_dues_tier for the scope's year. The writer takes the
 * org FOR KEY SHARE, then the member's profile, then the event FOR SHARE
 * (context/knowledge/patterns/event-row-lock-order.md), so an archive in flight makes it wait and
 * then refuses, and a registration-style writer holding the profile before the event never
 * deadlocks with it.
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { selectMemberDuesTier } from "./select-member-tier";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  /** A member of the org with no participation in the event. */
  outsider: randomUUID(),
  /** A confirmed participant who answered not_attending. */
  absent: randomUUID(),
  event: randomUUID(),
  archivedEvent: randomUUID(),
  eventTier: randomUUID(),
  archivedTier: randomUUID(),
  annualTier: randomUUID(),
  /** An event tier of a year that is not the scope's year: the annual path must not see it. */
  otherYearTier: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function preference(eventId: string) {
  const [row] = await sql()<{ fee_tier_id: string }[]>`
    SELECT fee_tier_id FROM public.event_dues_preferences
    WHERE org_id = ${ids.org} AND event_id = ${eventId} AND profile_id = ${ids.member}`;
  return row?.fee_tier_id ?? null;
}

async function selectedDuesTier() {
  const [row] = await sql()<{ selected_dues_tier: string | null }[]>`
    SELECT selected_dues_tier FROM public.profiles WHERE id = ${ids.member}`;
  return row?.selected_dues_tier ?? null;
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

describe.skipIf(!client)("selectMemberDuesTier (playa-0i3qp.11.2.25)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Dues tier select', ${`dues-tier-select-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.archivedEvent}, ${ids.org}, ${`old-${ids.archivedEvent}`}, 'Old burn', 'archived',
          ${`${YEAR - 1}-08-25`}, ${`${YEAR - 1}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.outsider}, ${ids.org}, ${ids.outsider.slice(0, 12)}, 'member', 'active'),
          (${ids.absent}, ${ids.org}, ${ids.absent.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.archivedEvent}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.org}, ${ids.event}, ${ids.absent}, 'confirmed', 'not_attending')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.eventTier}, ${ids.org}, ${ids.event}, 'base_dues', 'Burn dues', 400, ${YEAR}),
        (${ids.archivedTier}, ${ids.org}, ${ids.archivedEvent}, 'base_dues', 'Old burn dues', 350, ${YEAR - 1}),
        (${ids.annualTier}, ${ids.org}, NULL, 'supporter', 'Annual supporter', 900, ${YEAR}),
        (${ids.otherYearTier}, ${ids.org}, NULL, 'supporter', 'Next year supporter', 950, ${YEAR + 1})`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.event_dues_preferences WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.profiles SET selected_dues_tier = NULL WHERE id = ${ids.member}`;
      await tx`UPDATE public.events SET status = 'published' WHERE id = ${ids.event}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_dues_preferences WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("records the event's tier as the member's event preference, leaving the annual column alone", async () => {
    await expect(
      selectMemberDuesTier(ids.org, ids.member, { year: YEAR, eventId: ids.event }, "base"),
    ).resolves.toEqual({ feeTierId: ids.eventTier, name: "base_dues", displayName: "Burn dues", amount: 400 });
    expect(await preference(ids.event)).toBe(ids.eventTier);
    expect(await selectedDuesTier()).toBeNull();
  });

  it("records the scope year's event-less tier on the profile on the annual path", async () => {
    await expect(selectMemberDuesTier(ids.org, ids.member, { year: YEAR }, "supporter")).resolves.toMatchObject({
      feeTierId: ids.annualTier,
    });
    expect(await selectedDuesTier()).toBe("supporter");
    expect(await preference(ids.event)).toBeNull();
  });

  it("does not offer an event's tier on the annual path", async () => {
    await expect(selectMemberDuesTier(ids.org, ids.member, { year: YEAR }, "base")).rejects.toMatchObject({
      message: "Invalid tier",
    });
    expect(await selectedDuesTier()).toBeNull();
  });

  it.each([
    ["no participation (not the FK's 500)", () => ids.outsider],
    ["a not_attending answer", () => ids.absent],
  ])("refuses a member with %s and writes nothing", async (_label, profileId) => {
    await expect(
      selectMemberDuesTier(ids.org, profileId(), { year: YEAR, eventId: ids.event }, "base"),
    ).rejects.toMatchObject({ code: "VALIDATION", message: "You are not taking part in this event" });
    const [row] = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.event_dues_preferences WHERE profile_id = ${profileId()}`;
    expect(row?.n).toBe(0);
  });

  it("refuses an archived event and writes nothing", async () => {
    await expect(
      selectMemberDuesTier(ids.org, ids.member, { year: YEAR - 1, eventId: ids.archivedEvent }, "base"),
    ).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await preference(ids.archivedEvent)).toBeNull();
  });

  it("waits for an archive in flight, then refuses", async () => {
    // Arrange: the holder archives the event and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

      // Act: the choice queues on the event's FOR SHARE behind the archive.
      const choice = selectMemberDuesTier(ids.org, ids.member, { year: YEAR, eventId: ids.event }, "base");
      choice.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the choice reads the committed archive. A check before the lock would have written.
      await expect(choice).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
      expect(await preference(ids.event)).toBeNull();
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("waits behind a writer holding the profile, before it locks the event, so there is no deadlock", async () => {
    // Arrange: a registration-style writer holds the member's profile FOR UPDATE.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.member} FOR UPDATE`;

      // Act: the choice queues on the profile. It must not hold the event yet.
      const choice = selectMemberDuesTier(ids.org, ids.member, { year: YEAR, eventId: ids.event }, "base");
      choice.catch(() => undefined);
      await waitForBlockedBy(pid);
      // The holder now takes the event FOR UPDATE. Had the choice taken the event first, this waits
      // on it while it waits on us (40P01). With the lattice order, the event is free.
      await holder`SET LOCAL lock_timeout = '1s'`;
      await holder`SELECT id FROM public.events WHERE id = ${ids.event} FOR UPDATE`;
      await holder`COMMIT`;

      // Assert: the choice then completes.
      await expect(choice).resolves.toMatchObject({ feeTierId: ids.eventTier });
      expect(await preference(ids.event)).toBe(ids.eventTier);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it("serializes the annual write behind a writer holding the profile", async () => {
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.profiles WHERE id = ${ids.member} FOR UPDATE`;

      const choice = selectMemberDuesTier(ids.org, ids.member, { year: YEAR }, "supporter");
      choice.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      await expect(choice).resolves.toMatchObject({ feeTierId: ids.annualTier });
      expect(await selectedDuesTier()).toBe("supporter");
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
