// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listApplications } from "../queries/applications";
import { getMemberBikeStatus } from "../queries/bikes";
import { listMemberCustomChecklistItems, listOnboardingProgress } from "../queries/onboarding";
import { listScholarships } from "../queries/scholarships";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

// playa-0i3qp.11.127: a member list with no year or eventId spans every year. For a caller who
// cannot see drafts (ADR-128), `hideDraftEvents` leaves rows of draft events out in the query
// itself, before limit and offset, while annual rows and rows of published events stay.
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_ANNUAL_ROWS_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_ANNUAL_ROWS_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2042;
const ids = {
  org: randomUUID(),
  published: randomUUID(),
  draft: randomUUID(),
  member: randomUUID(),
  category: randomUUID(),
  item: randomUUID(),
  bikeType: randomUUID(),
};

describe.skipIf(!client)("member lists leave draft-event rows out when asked", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Draft Rows Org', ${`draft-rows-${ids.org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.published}, ${ids.org}, 'main', 'Main Event', 'published', '2042-08-20', '2042-09-05', 'UTC'),
        (${ids.draft}, ${ids.org}, 'draft', 'Draft Event', 'draft', '2042-05-01', '2042-05-03', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, last_name, referral_code, role, status) VALUES
        (${ids.member}, ${ids.org}, 'Draft', 'Member', ${ids.member.slice(0, 12)}, 'member', 'active')`;
      // Event-owned member rows must name a participant of that event (*_participant_same_event_fkey).
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.published}, ${ids.member}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.draft}, ${ids.member}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.checklist_categories (id, org_id, name) VALUES (${ids.category}, ${ids.org}, 'Gear')`;
      await tx`INSERT INTO public.checklist_items (id, org_id, category_id, name) VALUES
        (${ids.item}, ${ids.org}, ${ids.category}, 'Tent')`;
      await tx`INSERT INTO public.bike_types (id, org_id, name) VALUES (${ids.bikeType}, ${ids.org}, 'Cruiser')`;
      for (const [eventId, label] of [
        [null, "annual"],
        [ids.published, "published"],
        [ids.draft, "draft"],
      ] as const) {
        // Every row carries the year (`applications.year` is NOT NULL); the event id decides visibility.
        const year = YEAR;
        await tx`INSERT INTO public.member_checklist_progress (org_id, event_id, year, user_id, item_id, completed)
          VALUES (${ids.org}, ${eventId}, ${year}, ${ids.member}, ${ids.item}, true)`;
        await tx`INSERT INTO public.member_custom_checklist_items (org_id, event_id, year, user_id, category_id, name)
          VALUES (${ids.org}, ${eventId}, ${year}, ${ids.member}, ${ids.category}, ${label})`;
        await tx`INSERT INTO public.scholarships (org_id, event_id, year, user_id, promo_code, discount_amount)
          VALUES (${ids.org}, ${eventId}, ${year}, ${ids.member}, ${`${label}-${ids.org}`}, 10)`;
        await tx`INSERT INTO public.applications (org_id, event_id, year, user_id, status)
          VALUES (${ids.org}, ${eventId}, ${year}, ${ids.member}, 'pending')`;
        await tx`INSERT INTO public.bike_rentals (org_id, event_id, year, member_id, type_id, status)
          VALUES (${ids.org}, ${eventId}, ${year}, ${ids.member}, ${ids.bikeType}, 'reserved')`;
      }
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const table of [
        "bike_rentals",
        "bike_types",
        "applications",
        "scholarships",
        "member_custom_checklist_items",
        "member_checklist_progress",
        "checklist_items",
        "checklist_categories",
        "event_participations",
        "events",
        "profiles",
      ]) {
        await tx`DELETE FROM ${tx(`public.${table}`)} WHERE org_id = ${ids.org}`;
      }
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  const visible = new Set([null, ids.published]);
  const all = new Set([null, ids.published, ids.draft]);
  const eventIds = (rows: Array<{ eventId: string | null }>) => new Set(rows.map((row) => row.eventId));
  const readers: ReadonlyArray<
    readonly [
      string,
      (filters: { hideDraftEvents?: boolean; limit?: number }) => Promise<Array<{ eventId: string | null }>>,
    ]
  > = [
    ["listOnboardingProgress", (f) => listOnboardingProgress(ids.org, { userId: ids.member, ...f })],
    ["listMemberCustomChecklistItems", (f) => listMemberCustomChecklistItems(ids.org, { userId: ids.member, ...f })],
    ["listScholarships", (f) => listScholarships(ids.org, { userId: ids.member, ...f })],
    ["listApplications", (f) => listApplications(ids.org, { userId: ids.member, ...f })],
    ["getMemberBikeStatus", (f) => getMemberBikeStatus(ids.org, ids.member, f)],
  ];

  it.each(readers)("%s: hideDraftEvents keeps annual and published rows and drops the draft's", async (_name, read) => {
    expect(eventIds(await read({ hideDraftEvents: true }))).toEqual(visible);
    expect(eventIds(await read({}))).toEqual(all);
  });

  it.each(readers.filter(([name]) => name !== "getMemberBikeStatus"))(
    "%s: the draft rows are left out before the limit, so a page of two is the two visible rows",
    async (_name, read) => {
      expect(eventIds(await read({ hideDraftEvents: true, limit: 2 }))).toEqual(visible);
    },
  );
});
