// @vitest-environment node

/**
 * promoteToActive keeps an application in its event and creates a missing one in the scope
 * event-resolved lists read (ADR-132, playa-0i3qp.11.3.7). Runs only against an isolated local
 * Supabase database: set REQUIRE_APPLICATION_EVENT_TESTS=1.
 */
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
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
  capOrg: randomUUID(),
  capEvent: randomUUID(),
  holder: randomUUID(),
  pendingMember: randomUUID(),
  declinedMember: randomUUID(),
  overflowMember: randomUUID(),
};
const capMembers = [ids.holder, ids.pendingMember, ids.declinedMember, ids.overflowMember];
// Lock-order case: A sorts before B, so promote's iteration for A (seat release, shift lock) runs first.
const [lockMemberA, lockMemberB] = [randomUUID(), randomUUID()].sort() as [string, string];
const lockIds = { org: randomUUID(), event: randomUUID(), shiftType: randomUUID(), shift: randomUUID() };
const upperMember = randomUUID();
const members = [ids.applied, ids.unapplied, ids.annualMember, ...capMembers, lockMemberA, lockMemberB, upperMember];

const { listApplications } = await import("@playa-os/db");
const { promoteToActive } = await import("./accounts-promote-to-active");

describe.skipIf(!client)("promoteToActive submit then list — isolated local Supabase", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const [orgId, year] of [
        [ids.eventOrg, 2047],
        [ids.annualOrg, 2048],
        [ids.capOrg, 2049],
        [lockIds.org, 2050],
      ] as const) {
        await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${orgId}, 'Promote Camp', ${`promote-${orgId}`})`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${orgId}, ${year}, 'active')`;
      }
      for (const [id, orgId] of [
        [ids.applied, ids.eventOrg],
        [ids.unapplied, ids.eventOrg],
        [ids.annualMember, ids.annualOrg],
        ...capMembers.map((id) => [id, ids.capOrg] as const),
        [lockMemberA, lockIds.org],
        [lockMemberB, lockIds.org],
        [upperMember, ids.eventOrg],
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
      // Two seats: one held, one free. The pending and declined members registered already.
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, capacity)
        VALUES (${ids.capEvent}, ${ids.capOrg}, 'burn-2049', 'Burn 2049', 'draft', '2049-08-25', 2)`;
      for (const [profileId, status] of [
        [ids.holder, "confirmed"],
        [ids.pendingMember, "pending"],
        [ids.declinedMember, "declined"],
      ] as const) {
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
          VALUES (${ids.capOrg}, ${ids.capEvent}, ${profileId}, ${status})`;
      }
      // Member A was declined but still holds a future shift, so promoting A releases it (locks the shift).
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date)
        VALUES (${lockIds.event}, ${lockIds.org}, 'burn-2050', 'Burn 2050', 'draft', '2050-08-25')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${lockIds.org}, ${lockIds.event}, ${lockMemberA}, 'declined')`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${lockIds.shiftType}, ${lockIds.org}, 'Greeter')`;
      await tx`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, start_time, end_time, max_slots, year, event_id, is_published)
        VALUES (${lockIds.shift}, ${lockIds.org}, ${lockIds.shiftType}, '2099-08-30', '09:00', '12:00', 5, 2099, ${lockIds.event}, true)`;
      await tx`INSERT INTO public.shift_signups (org_id, shift_id, user_id) VALUES (${lockIds.org}, ${lockIds.shift}, ${lockMemberA})`;
      await tx`INSERT INTO public.applications (org_id, user_id, year, event_id, status)
        VALUES (${ids.eventOrg}, ${upperMember}, 2047, ${ids.event}, 'draft')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    const orgs = [ids.eventOrg, ids.annualOrg, ids.capOrg, lockIds.org];
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.shift_signups WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.shifts WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.shift_types WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id IN ${tx(orgs)}`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN ${tx(orgs)}`;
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
    expect(
      await promoteToActive(ids.eventOrg, [ids.applied, ids.unapplied], { eventId: ids.event, year: 2047 }),
    ).toEqual({ promoted: 2 });
    // upperMember's draft application in the same event belongs to a later test.
    const listed = (await listApplications(ids.eventOrg, { eventId: ids.event })).filter(
      (app) => app.userId !== upperMember,
    );
    expect(listed.map((app) => app.userId).sort()).toEqual([ids.applied, ids.unapplied].sort());
    expect(listed.every((app) => app.status === "approved" && app.eventId === ids.event)).toBe(true);
    if (!client) throw new Error("no database");
    const all = await client`SELECT 1 FROM public.applications
      WHERE org_id = ${ids.eventOrg} AND user_id <> ${upperMember}`;
    expect(all).toHaveLength(2);
    // playa-0i3qp.11.5.3: each gets a confirmed participation in that event, through the shared writer.
    const participations = await client`
      SELECT profile_id, status FROM public.event_participations WHERE org_id = ${ids.eventOrg} AND event_id = ${ids.event}
        AND profile_id <> ${upperMember}`;
    expect(participations.map((row) => [row.profile_id, row.status]).sort()).toEqual(
      [
        [ids.applied, "confirmed"],
        [ids.unapplied, "confirmed"],
      ].sort(),
    );
  });

  it("creates an annual application in a year with no event", async () => {
    expect(await promoteToActive(ids.annualOrg, [ids.annualMember], { year: 2048 })).toEqual({ promoted: 1 });
    const listed = await listApplications(ids.annualOrg, { year: 2048 });
    expect(listed).toEqual([expect.objectContaining({ userId: ids.annualMember, eventId: null, status: "approved" })]);
    if (!client) throw new Error("no database");
    const years = await client`SELECT year FROM public.member_camp_years WHERE org_id = ${ids.annualOrg}`;
    expect(years.map((row) => row.year)).toEqual([2048]);
  });

  it("confirms an existing pending participation, keeps a declined one, and takes only the free seat", async () => {
    const scope = { eventId: ids.capEvent, year: 2049 };
    expect(await promoteToActive(ids.capOrg, [ids.pendingMember, ids.declinedMember], scope)).toEqual({
      promoted: 2,
    });
    if (!client) throw new Error("no database");
    const rows = await client<{ profile_id: string; status: string }[]>`
      SELECT profile_id, status FROM public.event_participations
      WHERE org_id = ${ids.capOrg} AND event_id = ${ids.capEvent} AND profile_id IN ${client([ids.pendingMember, ids.declinedMember])}`;
    expect(Object.fromEntries(rows.map((row) => [row.profile_id, row.status]))).toEqual({
      [ids.pendingMember]: "confirmed",
      [ids.declinedMember]: "declined",
    });
  });

  it("refuses a batch that would exceed the event's capacity and promotes nobody", async () => {
    await expect(
      promoteToActive(ids.capOrg, [ids.overflowMember], { eventId: ids.capEvent, year: 2049 }),
    ).rejects.toMatchObject({ code: "EVENT_FULL", extra: { confirmed: 2, capacity: 2 } });
    if (!client) throw new Error("no database");
    const [profile] = await client<
      { status: string }[]
    >`SELECT status FROM public.profiles WHERE id = ${ids.overflowMember}`;
    expect(profile?.status).toBe("registered");
    const held = await client`SELECT 1 FROM public.event_participations WHERE profile_id = ${ids.overflowMember}`;
    expect(held).toHaveLength(0);
  });

  it("promotes an uppercase id once: one application, approved in place, confirmed", async () => {
    expect(
      await promoteToActive(ids.eventOrg, [upperMember.toUpperCase()], { eventId: ids.event, year: 2047 }),
    ).toEqual({
      promoted: 1,
    });
    if (!client) throw new Error("no database");
    const apps = await client<{ status: string }[]>`
      SELECT status FROM public.applications WHERE org_id = ${ids.eventOrg} AND user_id = ${upperMember}`;
    expect(apps.map((row) => row.status)).toEqual(["approved"]);
    const [participation] = await client<{ status: string }[]>`
      SELECT status FROM public.event_participations WHERE org_id = ${ids.eventOrg} AND profile_id = ${upperMember}`;
    expect(participation?.status).toBe("confirmed");
  });

  it("does not deadlock with a signup that holds a later member's profile while it waits on a released shift", async () => {
    if (!databaseUrl || !client) throw new Error("no database");
    const main = client;
    // Each side gets its own connection: a held lock must not starve the polling queries.
    const holder = postgres(databaseUrl, { max: 1, prepare: false });
    const side = postgres(databaseUrl, { max: 1, prepare: false });
    const blockedCount = async () => {
      const [row] = await main<{ n: number }[]>`
        SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE cardinality(pg_blocking_pids(pid)) > 0 AND datname = current_database()`;
      return row?.n ?? 0;
    };
    const waitFor = async (n: number) => {
      for (let i = 0; i < 250; i++) {
        if ((await blockedCount()) >= n) return;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error(`never reached ${n} parked transactions`);
    };
    let releaseHolder: () => void = () => undefined;
    let holderReady: () => void = () => undefined;
    const ready = new Promise<void>((resolve) => {
      holderReady = resolve;
    });
    const holderDone = holder.begin(async (tx) => {
      await tx`SELECT id FROM public.shifts WHERE id = ${lockIds.shift} FOR UPDATE`;
      holderReady();
      await new Promise<void>((resolve) => {
        releaseHolder = resolve;
      });
    });
    try {
      // The holder has the shift before either side starts.
      await ready;
      // Promote parks first, on the shift, in its iteration for A.
      const promote = promoteToActive(lockIds.org, [lockMemberA, lockMemberB], { eventId: lockIds.event, year: 2050 });
      promote.catch(() => undefined); // settled below; this only marks a rejection as handled
      await waitFor(1);
      // The signup-shaped side: B's profile FOR KEY SHARE (its foreign-key check), then the shift.
      const signup = side.begin(async (tx) => {
        await tx`SELECT id FROM public.profiles WHERE id = ${lockMemberB} FOR KEY SHARE`;
        await tx`SELECT id FROM public.shifts WHERE id = ${lockIds.shift} FOR UPDATE`;
      });
      signup.catch(() => undefined);
      await waitFor(2);
      releaseHolder();
      await holderDone;

      const [promoted, signedUp] = await Promise.allSettled([promote, signup]);
      const deadlocked = [promoted, signedUp].some(
        (result) => result.status === "rejected" && (result.reason as { code?: string }).code === "40P01",
      );
      expect(deadlocked).toBe(false);
      expect(promoted).toMatchObject({ status: "fulfilled", value: { promoted: 2 } });
      expect(signedUp.status).toBe("fulfilled");
      const held =
        await main`SELECT 1 FROM public.shift_signups WHERE shift_id = ${lockIds.shift} AND user_id = ${lockMemberA} AND canceled_at IS NULL`;
      expect(held).toHaveLength(0);
    } finally {
      releaseHolder();
      await holderDone.catch(() => undefined);
      await holder.end();
      await side.end();
    }
  });
});
