// @vitest-environment node

import type { Tx } from "@playa-os/db";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/push", () => ({ sendPush: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("../email/client", () => ({
  sendBulkEmails: vi.fn().mockResolvedValue(undefined),
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

/**
 * Lock order for participation writers against org-row and multi-event lockers, on an isolated
 * local Postgres (playa-0i3qp.11.2.33, context/knowledge/patterns/event-row-lock-order.md).
 *
 * - A writer inserts annual and participation rows whose org_id foreign key takes FOR KEY SHARE on
 *   the org. Organizer decisions and admin member edits hold the org FOR UPDATE and then wait for
 *   the event or the member's profile. So a writer takes the org KEY SHARE before anything else.
 * - A history save (yearsAttended) writes annual rows only, and only for years no event owns (ADR-132,
 *   playa-0i3qp.11.5.4): it takes no event lock, so an event source edit holding two events FOR
 *   UPDATE never blocks it.
 *
 * Each deterministic case holds the other side's first lock, waits until the writer is blocked,
 * then takes the other side's next lock under a 3s lock_timeout. With the old order that next lock
 * closes a cycle and Postgres aborts one side with 40P01.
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
const db = client ? drizzle(client, { schema }) : null;

const { writeParticipation } = await import("./write");
const { updateMemberSelfProfile } = await import("../members/self-profile");
const { decideEventParticipation } = await import("../members/event-participation-status");
const { updateOrgEvent } = await import("../org/event-writes");
const { updateGroupMemberProfile } = await import("../queries/member-groups-edit");
const { writeAdminFullProfile } = await import("../members/admin-full-profile-write");
const { writeOwnProfile } = await import("./own-profile-write");
const { requestPayerShelter } = await import("../shelters/payer-requests");
const { runAdminMemberOperation } = await import("../members/admin-operations");

/** Two events with A < B by id, so a source edit locks A before B. */
const [eventA, eventB] = [randomUUID(), randomUUID()].sort();
/** The history save mirrors the removed year before the added one: B (YEAR_B) before A (YEAR_A). */
const YEAR_A = 2024;
const YEAR_B = 2023;
/** A year no event owns: the only year the history save writes. */
const YEAR_ANNUAL = 2021;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  writer: randomUUID(),
  volunteer: randomUUID(),
  historian: randomUUID(),
  leader: randomUUID(),
  grouped: randomUUID(),
  requester: randomUUID(),
  payer: randomUUID(),
  /** Two members whose admin edits set each other as referrer (#2352 review). */
  cycleA: randomUUID(),
  cycleB: randomUUID(),
  group: randomUUID(),
  /** No legacy mapping: a group edit on it writes only the existing participation. */
  eventC: randomUUID(),
  eventA: eventA as string,
  eventB: eventB as string,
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
  throw new Error("Second transaction never blocked on the first one's lock");
}

/** The writer's event-scope write on A, A being YEAR_A's main event; it inserts the missing annual row. */
function writeAttending() {
  if (!db) throw new Error("no database");
  return db.transaction(async (tx) => {
    await writeParticipation(
      tx as unknown as Tx,
      { orgId: ids.org, profileId: ids.writer, scope: { eventId: ids.eventA } },
      { attendanceResponse: "attending" },
      { create: false },
    );
  });
}

/**
 * The historian un-ticks YEAR_B and ticks YEAR_A and YEAR_ANNUAL. A and B are event-owned, so only
 * YEAR_ANNUAL is written; no main event is touched.
 */
function saveHistory() {
  // A history-only save sends no camp fields, so it needs no annual year.
  return updateMemberSelfProfile(ids.org, ids.historian, { yearsAttended: [YEAR_A, YEAR_ANNUAL] }, null);
}

async function annualYears(profileId: string): Promise<number[]> {
  const rows = await sql()<{ year: number }[]>`
    SELECT year FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${profileId} ORDER BY year`;
  return rows.map((row) => row.year);
}

async function insertProfile(tx: postgres.TransactionSql, id: string, role: string) {
  await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
    VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, ${role}, 'active')`;
}

async function insertEvent(tx: postgres.TransactionSql, id: string, slug: string, year: number) {
  await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
    VALUES (${id}, ${ids.org}, ${slug}, ${slug}, 'published', ${`${year}-08-25`}, ${`${year}-09-02`}, 'America/Denver', 'theme_camp')`;
  await tx`INSERT INTO public.legacy_camp_year_details (org_id, event_id, source_year, source_status)
    VALUES (${ids.org}, ${id}, ${year}, 'finalized')`;
}

describe.skipIf(!enabled)(
  "participation writer lock order vs org and multi-event lockers (playa-0i3qp.11.2.33)",
  () => {
    beforeAll(async () => {
      await withLegacyAnnualSeed(sql(), async (tx) => {
        await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Lock Camp', ${`lock-${ids.org}`}, 'theme_camp')`;
        await insertProfile(tx, ids.admin, "admin");
        await insertProfile(tx, ids.writer, "member");
        await insertProfile(tx, ids.volunteer, "member");
        await insertProfile(tx, ids.historian, "member");
        await insertEvent(tx, ids.eventA, "lock-a", YEAR_A);
        await insertEvent(tx, ids.eventB, "lock-b", YEAR_B);
        for (const id of [ids.leader, ids.grouped, ids.requester, ids.payer, ids.cycleA, ids.cycleB]) {
          await insertProfile(tx, id, "member");
        }
        await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
          VALUES (${ids.eventC}, ${ids.org}, 'lock-c', 'lock-c', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
          VALUES (${ids.org}, ${ids.eventC}, ${ids.grouped}, 'confirmed')`;
        await tx`INSERT INTO public.member_groups (id, org_id, name, leader_profile_id)
          VALUES (${ids.group}, ${ids.org}, 'Lock Group', ${ids.leader})`;
        await tx`INSERT INTO public.member_group_members (org_id, group_id, profile_id, role, status) VALUES
          (${ids.org}, ${ids.group}, ${ids.leader}, 'leader', 'active'),
          (${ids.org}, ${ids.group}, ${ids.grouped}, 'member', 'active')`;
        await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR_A}, 'active')`;
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.eventA}, ${ids.writer}, 'confirmed')`;
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.eventA}, ${ids.volunteer}, 'pending')`;
        // The referrer-cycle members are registered for eventA, so an event-scoped own save writes
        // their participation (writeEventScope) instead of failing as not registered.
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
          (${ids.org}, ${ids.eventA}, ${ids.cycleA}, 'confirmed'),
          (${ids.org}, ${ids.eventA}, ${ids.cycleB}, 'confirmed')`;
      });
    });

    beforeEach(async () => {
      await withLegacyAnnualSeed(sql(), async (tx) => {
        // The writer has no annual row, so its write inserts one (org KEY SHARE through the FK).
        await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.profile_edit_logs WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.shelter_payer_requests WHERE org_id = ${ids.org}`;
        await tx`UPDATE public.event_participations SET attendance_response = NULL WHERE org_id = ${ids.org}`;
        await tx`UPDATE public.event_participations SET status = 'pending', decided_at = NULL
        WHERE org_id = ${ids.org} AND profile_id = ${ids.volunteer}`;
        await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ${ids.org}`;
        // The historian attended YEAR_B; the save un-ticks it and ticks YEAR_A and YEAR_ANNUAL.
        await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
        VALUES (${ids.org}, ${ids.historian}, ${YEAR_B}, 'attending')`;
      });
    });

    afterAll(async () => {
      if (!client) return;
      await withLegacyAnnualSeed(client, async (tx) => {
        await tx`DELETE FROM public.profile_edit_logs WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.shelter_payer_requests WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_group_members WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_groups WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
        await tx`UPDATE public.events SET source_event_id = NULL WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
        await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      });
      await client.end();
    });

    /** A decision holds the org FOR UPDATE, then locks the event FOR UPDATE to count seats. */
    it("takes the org first, so a decision holding the org and wanting the event is never deadlocked", async () => {
      let write: Promise<unknown> | undefined;
      await sql().begin(async (tx) => {
        const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await tx`SET LOCAL lock_timeout = '3s'`;
        await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
        write = writeAttending();
        write.catch(() => undefined);
        await waitForBlockedBy(pid);
        // The writer is queued on the org and holds no event lock, so this is granted at once.
        await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.eventA} FOR UPDATE`;
      });

      await expect(write).resolves.toBeUndefined();
      expect(await annualYears(ids.writer)).toEqual([YEAR_A]);
    });

    /** An admin member edit holds the org FOR UPDATE, then locks the member's profile (pre-dates PR1). */
    it("takes the org first, so an admin edit holding the org and wanting the profile is never deadlocked", async () => {
      let write: Promise<unknown> | undefined;
      await sql().begin(async (tx) => {
        const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await tx`SET LOCAL lock_timeout = '3s'`;
        await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
        write = writeAttending();
        write.catch(() => undefined);
        await waitForBlockedBy(pid);
        await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.writer} FOR UPDATE`;
      });

      await expect(write).resolves.toBeUndefined();
      expect(await annualYears(ids.writer)).toEqual([YEAR_A]);
    });

    /** A source edit on A holds A then B FOR UPDATE; the history save needs neither. */
    it("commits a history save while a source edit holds both events, taking no event lock", async () => {
      await sql().begin(async (tx) => {
        await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.eventA} FOR UPDATE`;
        await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.eventB} FOR UPDATE`;
        // Inside the open edit: a save that waited on either event would never resolve here.
        await expect(saveHistory()).resolves.toMatchObject({ ok: true });
      });

      // YEAR_B's annual row is left as it was; YEAR_A, event-owned, gets none.
      expect(await annualYears(ids.historian)).toEqual([YEAR_ANNUAL, YEAR_B]);
    });

    it("runs real decisions alongside writes that insert the annual row without a deadlock (5 rounds)", async () => {
      for (let round = 0; round < 5; round++) {
        await withLegacyAnnualSeed(
          sql(),
          (tx) => tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${ids.writer}`,
        );
        await sql()`UPDATE public.event_participations SET status = 'pending', decided_at = NULL
        WHERE org_id = ${ids.org} AND profile_id = ${ids.volunteer}`;
        const [participation] = await sql()<{ id: string }[]>`
        SELECT id FROM public.event_participations WHERE org_id = ${ids.org} AND profile_id = ${ids.volunteer}`;
        const [decided, written] = await Promise.allSettled([
          decideEventParticipation({
            orgId: ids.org,
            eventId: ids.eventA,
            participationId: participation?.id ?? "",
            decision: "confirmed",
            editorProfileId: ids.admin,
          }),
          writeAttending(),
        ]);
        expect(decided, `round ${round}`).toMatchObject({ status: "fulfilled" });
        expect(written, `round ${round}`).toMatchObject({ status: "fulfilled" });
      }
    });

    it("runs real source edits alongside history saves without a deadlock (5 rounds)", async () => {
      for (let round = 0; round < 5; round++) {
        await withLegacyAnnualSeed(sql(), async (tx) => {
          await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org} AND user_id = ${ids.historian}`;
          await tx`INSERT INTO public.member_camp_years (org_id, user_id, year, attendance_response)
          VALUES (${ids.org}, ${ids.historian}, ${YEAR_B}, 'attending')`;
        });
        await sql()`UPDATE public.events SET source_event_id = NULL WHERE org_id = ${ids.org}`;
        const [edited, saved] = await Promise.allSettled([
          updateOrgEvent({ orgId: ids.org, actorProfileId: ids.admin }, ids.eventA, { sourceEventId: ids.eventB }),
          saveHistory(),
        ]);
        expect(edited, `round ${round}`).toMatchObject({ status: "fulfilled" });
        expect(saved, `round ${round}`).toMatchObject({ status: "fulfilled", value: { ok: true } });
      }
    });

    /**
     * An admin member edit holds the org FOR UPDATE, then locks the target's profile. Each case
     * starts a writer that writes or locks that profile first and reaches the org afterwards, then
     * takes the profile as the admin edit would.
     */
    async function holdOrgThenProfile(profileId: string, start: () => Promise<unknown>) {
      let work: Promise<unknown> | undefined;
      await sql().begin(async (tx) => {
        const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
        await tx`SET LOCAL lock_timeout = '3s'`;
        await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
        work = start();
        work.catch(() => undefined);
        await waitForBlockedBy(pid);
        // The writer is queued on the org and holds no profile lock, so this is granted at once.
        await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${profileId} FOR UPDATE`;
      });
      // Wrapped, so the caller's await does not unwrap the writer's promise.
      return { work: work as Promise<unknown> };
    }

    function groupEdit(phone = "555-0100") {
      return updateGroupMemberProfile({
        leaderProfileId: ids.leader,
        targetProfileId: ids.grouped,
        orgId: ids.org,
        fields: { phone, arrivalDate: "2099-08-26" },
        scope: { eventId: ids.eventC },
      });
    }

    it("takes the org before a group edit writes the profile", async () => {
      const edit = await holdOrgThenProfile(ids.grouped, () => groupEdit());
      await expect(edit.work).resolves.toMatchObject({ updatedCampYearFields: ["arrivalDate"] });
    });

    it("takes the org before the legacy admin full edit writes the profile (pre-dates this PR)", async () => {
      const edit = await holdOrgThenProfile(ids.grouped, () =>
        writeAdminFullProfile({
          orgId: ids.org,
          profileId: ids.grouped,
          scope: { year: YEAR_A },
          profile: { phone: "555-0101" },
          participation: { arrivalDate: null },
        }),
      );
      await expect(edit.work).resolves.toBeUndefined();
      expect(await annualYears(ids.grouped)).toEqual([YEAR_A]);
    });

    type ReferrerEdit = (profileId: string, referrerId: string) => Promise<void>;
    const adminFullEdit: ReferrerEdit = (profileId, referrerId) =>
      writeAdminFullProfile({
        orgId: ids.org,
        profileId,
        scope: { year: YEAR_A },
        profile: { referredByUserId: referrerId },
        participation: { arrivalDate: null },
      });
    /** The event own-profile save: writeEventScope on the member's eventA participation. */
    const eventOwnSave: ReferrerEdit = async (profileId, referrerId) => {
      await writeOwnProfile(
        { orgId: ids.org, profileId },
        { eventId: ids.eventA },
        { referredByUserId: referrerId },
        { arrivalDate: null },
      );
    };
    /** The annual own-profile save: the annual row, mirrored to YEAR_A's main event. */
    const annualOwnSave: ReferrerEdit = async (profileId, referrerId) => {
      const result = await updateMemberSelfProfile(
        ids.org,
        profileId,
        {
          year: YEAR_A,
          profile: { referredByUserId: referrerId },
          campYear: { arrivalDate: `${YEAR_A}-08-26` },
        },
        YEAR_A,
      );
      expect(result).toMatchObject({ ok: true });
    };
    /** Each pair runs its first edit for A (referrer B) and its second for B (referrer A). */
    const referrerEdits: Record<string, [ReferrerEdit, ReferrerEdit]> = {
      "admin full edits (#2352 review)": [adminFullEdit, adminFullEdit],
      "event own-profile saves (#2366 review)": [eventOwnSave, eventOwnSave],
      "annual and event own-profile saves (#2366 review)": [annualOwnSave, eventOwnSave],
    };

    it.each(Object.entries(referrerEdits))(
      "does not deadlock two %s that set each other as referrer",
      async (_, [editA, editB]) => {
        // Each edit's UPDATE took its profile NO KEY UPDATE and, through the referrer foreign key,
        // KEY SHARE on the other's; writeParticipation then upgraded its profile to FOR UPDATE, which
        // that KEY SHARE blocks. Released together off an org hold, the two used to deadlock (40P01).
        for (let round = 0; round < 5; round++) {
          await sql()`UPDATE public.profiles SET referred_by_user_id = NULL
          WHERE org_id = ${ids.org} AND id IN (${ids.cycleA}, ${ids.cycleB})`;
          let edits: Promise<PromiseSettledResult<void>[]> | undefined;
          await sql().begin(async (tx) => {
            const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
            await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
            edits = Promise.allSettled([editA(ids.cycleA, ids.cycleB), editB(ids.cycleB, ids.cycleA)]);
            // Both edits queue on the org, then start together when this hold commits.
            const deadline = Date.now() + 5_000;
            for (;;) {
              const [row] = await sql()<{ waiting: number }[]>`
              SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))`;
              if ((row?.waiting ?? 0) >= 2) break;
              if (Date.now() > deadline) throw new Error("The two edits never queued on the org");
              await new Promise((resolve) => setTimeout(resolve, 20));
            }
          });
          const results = await (edits as Promise<PromiseSettledResult<void>[]>);
          expect(results, `round ${round}`).toEqual([
            { status: "fulfilled", value: undefined },
            { status: "fulfilled", value: undefined },
          ]);
        }
        const rows = await sql()<{ id: string; referred_by_user_id: string | null }[]>`
        SELECT id, referred_by_user_id FROM public.profiles WHERE id IN (${ids.cycleA}, ${ids.cycleB}) ORDER BY id`;
        expect(new Map(rows.map((r) => [r.id, r.referred_by_user_id]))).toEqual(
          new Map([
            [ids.cycleA, ids.cycleB],
            [ids.cycleB, ids.cycleA],
          ]),
        );
      },
    );

    it("takes the org before an annual payer request locks the profiles (pre-dates this PR)", async () => {
      const request = await holdOrgThenProfile(ids.requester, () =>
        requestPayerShelter({ orgId: ids.org, userId: ids.requester, payerUserId: ids.payer, year: YEAR_A }),
      );
      await expect(request.work).resolves.toMatchObject({ ok: true });
    });

    it("runs real admin member edits alongside group edits without a deadlock (5 rounds)", async () => {
      for (let round = 0; round < 5; round++) {
        const [admin, group] = await Promise.allSettled([
          runAdminMemberOperation(
            { orgId: ids.org, profileId: ids.admin },
            { action: "profile", profileId: ids.grouped, profile: { phone: `555-02${round}0` } },
            async () => ({ year: YEAR_A }),
          ),
          groupEdit(`555-03${round}0`),
        ]);
        expect(admin, `round ${round}`).toMatchObject({ status: "fulfilled" });
        expect(group, `round ${round}`).toMatchObject({ status: "fulfilled" });
      }
    });
  },
);
