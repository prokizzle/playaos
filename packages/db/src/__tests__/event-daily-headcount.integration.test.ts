// @vitest-environment node

import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { dbRls } from "../client";
import { getEventDailyHeadcount, getEventKitchenAllergyAlerts } from "../queries/event-reports";
import { buildRlsToken } from "../rls";
import { eventDailyHeadcount } from "../schema/schema";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_DAILY_HEADCOUNT_TESTS === "1";
const databaseUrlRls = process.env.DATABASE_URL_RLS;
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_DAILY_HEADCOUNT_TESTS=1 only with an isolated local Supabase database");
}
if (requested && !databaseUrlRls) {
  throw new Error("Set DATABASE_URL_RLS to the restricted local Supabase role for view RLS coverage");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  adminUser: randomUUID(),
  memberUser: randomUUID(),
  adminProfile: randomUUID(),
  memberProfile: randomUUID(),
  waitlistedProfile: randomUUID(),
  externalProfile: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  emptyEvent: randomUUID(),
  unknownOnlyEvent: randomUUID(),
  otherEvent: randomUUID(),
  mainKnown: randomUUID(),
  mainUnknown: randomUUID(),
  mainMember: randomUUID(),
  unknownOnlyFirst: randomUUID(),
  unknownOnlySecond: randomUUID(),
  regionalKnown: randomUUID(),
  otherKnown: randomUUID(),
  buildPhase: randomUUID(),
  strikePhase: randomUUID(),
  fallbackOrg: randomUUID(),
  fallbackEvent: randomUUID(),
  profileOnly: randomUUID(),
  eventWins: randomUUID(),
  answeredNone: randomUUID(),
  profileOnlyParticipation: randomUUID(),
  eventWinsParticipation: randomUUID(),
  answeredNoneParticipation: randomUUID(),
};

describe.skipIf(!client)("event daily headcount", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_phases WHERE org_id IN (${ids.org}, ${ids.otherOrg}, ${ids.fallbackOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN (${ids.org}, ${ids.otherOrg}, ${ids.fallbackOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg}, ${ids.fallbackOrg})`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.adminUser}, ${ids.memberUser})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg}, ${ids.fallbackOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg}, ${ids.fallbackOrg})`;
    });
    await client.end();
  });

  it("keeps same-year attendance, phase windows, dietary totals, and tenant reads event-scoped", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Headcount Org', ${`event-headcount-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Headcount Org', ${`event-headcount-${ids.otherOrg}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.adminUser}, ${`admin-${ids.adminUser}@events.invalid`}),
        (${ids.memberUser}, ${`member-${ids.memberUser}@events.invalid`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main event', 'published', '2036-09-01', '2036-09-07', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional event', 'published', '2036-06-01', '2036-06-02', 'UTC'),
        (${ids.emptyEvent}, ${ids.org}, 'empty-event', 'Empty event', 'published', '2036-07-01', '2036-07-02', 'UTC'),
        (${ids.unknownOnlyEvent}, ${ids.org}, 'unknown-only-event', 'Unknown-only event', 'published', '2036-07-10', '2036-07-12', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other organization event', 'published', '2036-06-01', '2036-06-02', 'UTC')`;
      await tx`INSERT INTO public.event_phases (id, org_id, event_id, key, label, start_date, end_date) VALUES
        (${ids.buildPhase}, ${ids.org}, ${ids.mainEvent}, 'build', 'Build', '2036-08-28', '2036-08-30'),
        (${ids.strikePhase}, ${ids.org}, ${ids.mainEvent}, 'strike', 'Strike', '2036-09-08', '2036-09-09')`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status) VALUES
        (${ids.adminProfile}, ${ids.org}, ${ids.adminUser}, ${ids.adminProfile.slice(0, 12)}, 'admin', 'active'),
        (${ids.memberProfile}, ${ids.org}, ${ids.memberUser}, ${ids.memberProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.waitlistedProfile}, ${ids.org}, NULL, ${ids.waitlistedProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.externalProfile}, ${ids.otherOrg}, NULL, ${ids.externalProfile.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations
        (id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions)
        VALUES
        (${ids.mainKnown}, ${ids.org}, ${ids.mainEvent}, ${ids.adminProfile}, 'confirmed', 'attending', '2036-08-31', '2036-09-04', ARRAY['vegan', 'vegetarian', 'gluten_free', 'dairy_free', 'nut_allergy', 'none', 'sesame']),
        (${ids.mainUnknown}, ${ids.org}, ${ids.mainEvent}, ${ids.memberProfile}, 'confirmed', 'attending', NULL, NULL, ARRAY['gluten_free']),
        (${ids.mainMember}, ${ids.org}, ${ids.mainEvent}, ${ids.waitlistedProfile}, 'waitlisted', 'attending', '2036-09-01', '2036-09-07', ARRAY['vegetarian']),
        (${ids.unknownOnlyFirst}, ${ids.org}, ${ids.unknownOnlyEvent}, ${ids.adminProfile}, 'confirmed', 'attending', NULL, NULL, ARRAY[]::text[]),
        (${ids.unknownOnlySecond}, ${ids.org}, ${ids.unknownOnlyEvent}, ${ids.memberProfile}, 'confirmed', 'attending', NULL, NULL, ARRAY[]::text[]),
        (${ids.regionalKnown}, ${ids.org}, ${ids.regionalEvent}, ${ids.adminProfile}, 'confirmed', 'attending', '2036-06-02', '2036-06-03', ARRAY['dairy_free']),
        (${ids.otherKnown}, ${ids.otherOrg}, ${ids.otherEvent}, ${ids.externalProfile}, 'confirmed', 'attending', '2036-06-02', '2036-06-03', ARRAY['nut_allergy'])`;
    });

    const mainDays = await getEventDailyHeadcount(ids.org, ids.mainEvent);
    expect(mainDays[0]).toMatchObject({ dateValue: "2036-08-28" });
    expect(mainDays.at(-1)).toMatchObject({ dateValue: "2036-09-09" });
    expect(mainDays.find((day) => day.dateValue === "2036-09-02")).toMatchObject({
      orgId: ids.org,
      eventId: ids.mainEvent,
      totalPresent: 1,
      vegans: 1,
      vegetarians: 1,
      glutenFree: 1,
      dairyFree: 1,
      nutAllergies: 1,
      otherRestrictions: 1,
      unknownDates: 1,
      projectedPresent: 2,
    });

    const regionalDays = await getEventDailyHeadcount(ids.org, ids.regionalEvent);
    expect(regionalDays.find((day) => day.dateValue === "2036-06-02")).toMatchObject({
      eventId: ids.regionalEvent,
      totalPresent: 1,
      dairyFree: 1,
      unknownDates: 0,
      projectedPresent: 1,
    });
    const emptyDays = await getEventDailyHeadcount(ids.org, ids.emptyEvent);
    expect(emptyDays).toHaveLength(2);
    expect(emptyDays[0]).toMatchObject({
      dateValue: "2036-07-01",
      totalPresent: 0,
      unknownDates: 0,
      projectedPresent: 0,
    });
    expect(emptyDays.at(-1)).toMatchObject({ dateValue: "2036-07-02", totalPresent: 0 });
    const unknownOnlyDays = await getEventDailyHeadcount(ids.org, ids.unknownOnlyEvent);
    expect(unknownOnlyDays.map((day) => day.projectedPresent)).toEqual([1, 1, 0]);
    expect(unknownOnlyDays.reduce((total, day) => total + day.projectedPresent, 0)).toBe(2);
    expect(unknownOnlyDays.map((day) => day.unknownDates)).toEqual([2, 2, 2]);
    await expect(getEventDailyHeadcount(ids.org, ids.otherEvent)).resolves.toEqual([]);

    const adminToken = buildRlsToken({ supabaseUserId: ids.adminUser, orgId: ids.org });
    const memberToken = buildRlsToken({ supabaseUserId: ids.memberUser, orgId: ids.org });
    const adminDay = await dbRls.rls(adminToken, (tx) =>
      tx
        .select({ totalPresent: eventDailyHeadcount.totalPresent })
        .from(eventDailyHeadcount)
        .where(
          and(
            eq(eventDailyHeadcount.orgId, ids.org),
            eq(eventDailyHeadcount.eventId, ids.mainEvent),
            eq(eventDailyHeadcount.dateValue, "2036-09-02"),
          ),
        ),
    );
    expect(adminDay).toEqual([{ totalPresent: 1 }]);
    await expect(
      dbRls.rls(memberToken, (tx) =>
        tx
          .select({ totalPresent: eventDailyHeadcount.totalPresent })
          .from(eventDailyHeadcount)
          .where(
            and(
              eq(eventDailyHeadcount.orgId, ids.org),
              eq(eventDailyHeadcount.eventId, ids.mainEvent),
              eq(eventDailyHeadcount.dateValue, "2036-09-02"),
            ),
          ),
      ),
    ).resolves.toEqual([]);
  });

  it("falls back to the profile's dietary answer until the member answers for the event (playa-0i3qp.11.2.28)", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    // Its own org, so this case runs alone or shuffled without the first case's fixtures.
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.fallbackOrg}, 'Synthetic Fallback Org', ${`event-headcount-${ids.fallbackOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.fallbackEvent}, ${ids.fallbackOrg}, 'fallback-event', 'Fallback event', 'published', '2036-10-01', '2036-10-02', 'UTC')`;
      // Camp-backfilled participations carry NULL dietary_restrictions; the answer lives on the profile.
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, dietary_restrictions) VALUES
        (${ids.profileOnly}, ${ids.fallbackOrg}, NULL, ${ids.profileOnly.slice(0, 12)}, 'member', 'active', ARRAY['vegan', 'nut_allergy']),
        (${ids.eventWins}, ${ids.fallbackOrg}, NULL, ${ids.eventWins.slice(0, 12)}, 'member', 'active', ARRAY['vegan']),
        (${ids.answeredNone}, ${ids.fallbackOrg}, NULL, ${ids.answeredNone.slice(0, 12)}, 'member', 'active', ARRAY['dairy_free'])`;
      await tx`INSERT INTO public.event_participations
        (id, org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions)
        VALUES
        (${ids.profileOnlyParticipation}, ${ids.fallbackOrg}, ${ids.fallbackEvent}, ${ids.profileOnly}, 'confirmed', 'attending', '2036-10-01', '2036-10-02', NULL),
        (${ids.eventWinsParticipation}, ${ids.fallbackOrg}, ${ids.fallbackEvent}, ${ids.eventWins}, 'confirmed', 'attending', '2036-10-01', '2036-10-02', ARRAY['gluten_free']),
        (${ids.answeredNoneParticipation}, ${ids.fallbackOrg}, ${ids.fallbackEvent}, ${ids.answeredNone}, 'confirmed', 'attending', '2036-10-01', '2036-10-02', ARRAY[]::text[])`;
    });

    const [firstDay] = await getEventDailyHeadcount(ids.fallbackOrg, ids.fallbackEvent);
    expect(firstDay).toMatchObject({
      dateValue: "2036-10-01",
      totalPresent: 3,
      // profileOnly: NULL event answer, so the profile's vegan + nut_allergy count.
      vegans: 1,
      nutAllergies: 1,
      // eventWins: the event answer replaces the profile's vegan.
      glutenFree: 1,
      // answeredNone: an empty event answer is still an answer, so the profile's dairy_free does not count.
      dairyFree: 0,
    });

    await expect(getEventKitchenAllergyAlerts(ids.fallbackOrg, ids.fallbackEvent)).resolves.toEqual([
      expect.objectContaining({
        date: "2036-10-01",
        dietaryRestrictions: ["gluten_free", "nut_allergy", "vegan"],
        totalWithRestrictions: 2,
      }),
    ]);
  });
});
