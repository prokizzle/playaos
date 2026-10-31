// @vitest-environment node

import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { dbRls } from "../client";
import { getEventParticipationSummary } from "../queries/event-reports";
import { buildRlsToken } from "../rls";
import { eventParticipationSummary } from "../schema/views";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_PARTICIPATION_SUMMARY_TESTS === "1";
const databaseUrlRls = process.env.DATABASE_URL_RLS;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_PARTICIPATION_SUMMARY_TESTS=1 only with an isolated local Supabase database");
}
if (requested && !databaseUrlRls) {
  throw new Error("Set DATABASE_URL_RLS to the restricted local Supabase role for view RLS coverage");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  profile: randomUUID(),
  otherProfile: randomUUID(),
  mainNullProfile: randomUUID(),
  mainNotAttendingProfile: randomUUID(),
  mainStrikeProfile: randomUUID(),
  mainPendingCrewProfile: randomUUID(),
  mainWaitlistedCrewProfile: randomUUID(),
  mainPendingProfile: randomUUID(),
  mainLegacyProfile: randomUUID(),
  externalProfile: randomUUID(),
  adminUser: randomUUID(),
  memberUser: randomUUID(),
  main: randomUUID(),
  regional: randomUUID(),
  empty: randomUUID(),
  other: randomUUID(),
  mainAttending: randomUUID(),
  mainUndecided: randomUUID(),
  mainNullResponse: randomUUID(),
  mainNotAttending: randomUUID(),
  mainStrikeCrew: randomUUID(),
  mainPendingCrew: randomUUID(),
  mainWaitlistedCrew: randomUUID(),
  mainPending: randomUUID(),
  mainLegacyUnknown: randomUUID(),
  regionalWaitlisted: randomUUID(),
  otherParticipation: randomUUID(),
};

describe.skipIf(!client)("event participation summary", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.camp_participation_details WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.adminUser}, ${ids.memberUser})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("reports counts for each same-year event independently and scopes by organization", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Summary Org', ${`event-summary-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Summary Org', ${`event-summary-${ids.otherOrg}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.adminUser}, ${`admin-${ids.adminUser}@events.invalid`}),
        (${ids.memberUser}, ${`member-${ids.memberUser}@events.invalid`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.main}, ${ids.org}, 'main-event', 'Main event', 'published', '2036-09-01', '2036-09-07', 'UTC'),
        (${ids.regional}, ${ids.org}, 'regional-event', 'Regional event', 'published', '2036-06-01', '2036-06-02', 'UTC'),
        (${ids.empty}, ${ids.org}, 'empty-event', 'Empty event', 'published', '2036-07-01', '2036-07-02', 'UTC'),
        (${ids.other}, ${ids.otherOrg}, 'other-event', 'Other organization event', 'published', '2036-06-01', '2036-06-02', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.profile}, ${ids.org}, ${ids.adminUser}, ${ids.profile.slice(0, 12)}, 'admin', 'active'),
        (${ids.otherProfile}, ${ids.org}, ${ids.memberUser}, ${ids.otherProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainNullProfile}, ${ids.org}, NULL, ${ids.mainNullProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainNotAttendingProfile}, ${ids.org}, NULL, ${ids.mainNotAttendingProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainStrikeProfile}, ${ids.org}, NULL, ${ids.mainStrikeProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainPendingCrewProfile}, ${ids.org}, NULL, ${ids.mainPendingCrewProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainWaitlistedCrewProfile}, ${ids.org}, NULL, ${ids.mainWaitlistedCrewProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainPendingProfile}, ${ids.org}, NULL, ${ids.mainPendingProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.mainLegacyProfile}, ${ids.org}, NULL, ${ids.mainLegacyProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.externalProfile}, ${ids.otherOrg}, NULL, ${ids.externalProfile.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.mainAttending}, ${ids.org}, ${ids.main}, ${ids.profile}, 'confirmed', 'attending'),
        (${ids.mainUndecided}, ${ids.org}, ${ids.main}, ${ids.otherProfile}, 'confirmed', 'undecided'),
        (${ids.mainNullResponse}, ${ids.org}, ${ids.main}, ${ids.mainNullProfile}, 'confirmed', NULL),
        (${ids.mainNotAttending}, ${ids.org}, ${ids.main}, ${ids.mainNotAttendingProfile}, 'confirmed', 'not_attending'),
        (${ids.mainStrikeCrew}, ${ids.org}, ${ids.main}, ${ids.mainStrikeProfile}, 'confirmed', 'attending'),
        (${ids.mainPendingCrew}, ${ids.org}, ${ids.main}, ${ids.mainPendingCrewProfile}, 'pending', 'attending'),
        (${ids.mainWaitlistedCrew}, ${ids.org}, ${ids.main}, ${ids.mainWaitlistedCrewProfile}, 'waitlisted', 'attending'),
        (${ids.mainPending}, ${ids.org}, ${ids.main}, ${ids.mainPendingProfile}, 'pending', 'undecided'),
        (${ids.mainLegacyUnknown}, ${ids.org}, ${ids.main}, ${ids.mainLegacyProfile}, 'legacy_unknown', NULL),
        (${ids.regionalWaitlisted}, ${ids.org}, ${ids.regional}, ${ids.profile}, 'waitlisted', 'undecided'),
        (${ids.otherParticipation}, ${ids.otherOrg}, ${ids.other}, ${ids.externalProfile}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.camp_participation_details (org_id, event_id, participation_id, is_build_crew, is_strike_crew)
        VALUES
          (${ids.org}, ${ids.main}, ${ids.mainAttending}, true, false),
          (${ids.org}, ${ids.main}, ${ids.mainStrikeCrew}, false, true),
          (${ids.org}, ${ids.main}, ${ids.mainPendingCrew}, true, false),
          (${ids.org}, ${ids.main}, ${ids.mainWaitlistedCrew}, false, true)`;
    });

    const populatedSummary = {
      orgId: ids.org,
      eventId: ids.main,
      confirmedParticipants: 5,
      attendingParticipants: 2,
      awaitingAttendanceResponse: 2,
      notAttendingParticipants: 1,
      waitlistedParticipants: 1,
      pendingParticipants: 2,
      legacyUnknownParticipants: 1,
      confirmedBuildCrew: 1,
      confirmedStrikeCrew: 1,
    };
    await expect(getEventParticipationSummary(ids.org, ids.main)).resolves.toEqual(populatedSummary);
    await expect(getEventParticipationSummary(ids.org, ids.regional)).resolves.toMatchObject({
      orgId: ids.org,
      eventId: ids.regional,
      confirmedParticipants: 0,
      attendingParticipants: 0,
      waitlistedParticipants: 1,
      confirmedBuildCrew: 0,
      confirmedStrikeCrew: 0,
    });
    await expect(getEventParticipationSummary(ids.org, ids.empty)).resolves.toEqual({
      orgId: ids.org,
      eventId: ids.empty,
      confirmedParticipants: 0,
      attendingParticipants: 0,
      awaitingAttendanceResponse: 0,
      notAttendingParticipants: 0,
      waitlistedParticipants: 0,
      pendingParticipants: 0,
      legacyUnknownParticipants: 0,
      confirmedBuildCrew: 0,
      confirmedStrikeCrew: 0,
    });
    await expect(getEventParticipationSummary(ids.org, ids.other)).resolves.toBeUndefined();

    const adminToken = buildRlsToken({ supabaseUserId: ids.adminUser, orgId: ids.org });
    const memberToken = buildRlsToken({ supabaseUserId: ids.memberUser, orgId: ids.org });
    await expect(
      dbRls.rls(adminToken, (tx) =>
        tx
          .select({
            orgId: eventParticipationSummary.orgId,
            eventId: eventParticipationSummary.eventId,
            confirmedParticipants: eventParticipationSummary.confirmedParticipants,
            attendingParticipants: eventParticipationSummary.attendingParticipants,
            awaitingAttendanceResponse: eventParticipationSummary.awaitingAttendanceResponse,
            notAttendingParticipants: eventParticipationSummary.notAttendingParticipants,
            waitlistedParticipants: eventParticipationSummary.waitlistedParticipants,
            pendingParticipants: eventParticipationSummary.pendingParticipants,
            legacyUnknownParticipants: eventParticipationSummary.legacyUnknownParticipants,
            confirmedBuildCrew: eventParticipationSummary.confirmedBuildCrew,
            confirmedStrikeCrew: eventParticipationSummary.confirmedStrikeCrew,
          })
          .from(eventParticipationSummary)
          .where(and(eq(eventParticipationSummary.orgId, ids.org), eq(eventParticipationSummary.eventId, ids.main))),
      ),
    ).resolves.toEqual([populatedSummary]);
    await expect(
      dbRls.rls(adminToken, (tx) =>
        tx
          .select({
            eventId: eventParticipationSummary.eventId,
            confirmedParticipants: eventParticipationSummary.confirmedParticipants,
            attendingParticipants: eventParticipationSummary.attendingParticipants,
            awaitingAttendanceResponse: eventParticipationSummary.awaitingAttendanceResponse,
            notAttendingParticipants: eventParticipationSummary.notAttendingParticipants,
            waitlistedParticipants: eventParticipationSummary.waitlistedParticipants,
            pendingParticipants: eventParticipationSummary.pendingParticipants,
            legacyUnknownParticipants: eventParticipationSummary.legacyUnknownParticipants,
            confirmedBuildCrew: eventParticipationSummary.confirmedBuildCrew,
            confirmedStrikeCrew: eventParticipationSummary.confirmedStrikeCrew,
          })
          .from(eventParticipationSummary)
          .where(and(eq(eventParticipationSummary.orgId, ids.org), eq(eventParticipationSummary.eventId, ids.empty))),
      ),
    ).resolves.toEqual([
      {
        eventId: ids.empty,
        confirmedParticipants: 0,
        attendingParticipants: 0,
        awaitingAttendanceResponse: 0,
        notAttendingParticipants: 0,
        waitlistedParticipants: 0,
        pendingParticipants: 0,
        legacyUnknownParticipants: 0,
        confirmedBuildCrew: 0,
        confirmedStrikeCrew: 0,
      },
    ]);
    await expect(
      dbRls.rls(memberToken, (tx) =>
        tx
          .select({ eventId: eventParticipationSummary.eventId })
          .from(eventParticipationSummary)
          .where(and(eq(eventParticipationSummary.orgId, ids.org), eq(eventParticipationSummary.eventId, ids.main))),
      ),
    ).resolves.toEqual([]);
  });
});
