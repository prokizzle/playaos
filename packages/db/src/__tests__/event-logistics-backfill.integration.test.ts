// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { backfillCanonicalEvents } from "../../../../scripts/backfill-canonical-events";
import { backfillEventLogistics } from "../../../../scripts/backfill-event-logistics";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { fixtureOrgReport } from "./backfill-org-report";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_LOGISTICS_BACKFILL_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_LOGISTICS_BACKFILL_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  foreignOrg: randomUUID(),
  user: randomUUID(),
  unparticipatingUser: randomUUID(),
  foreignProfile: randomUUID(),
  foreignDocument: randomUUID(),
  participation: randomUUID(),
  secondParticipation: randomUUID(),
  unparticipatingParticipation: randomUUID(),
  shiftType: randomUUID(),
  shift: randomUUID(),
  actorTestShift: randomUUID(),
  signup: randomUUID(),
  blockedSignup: randomUUID(),
  invalidActorSignup: randomUUID(),
  category: randomUUID(),
  item: randomUUID(),
  conflictItem: randomUUID(),
  missingTimestampItem: randomUUID(),
  progress: randomUUID(),
  conflictingProgress: randomUUID(),
  missingTimestampProgress: randomUUID(),
  recoverableProgress: randomUUID(),
  invalidChecklist: randomUUID(),
  customChecklist: randomUUID(),
  meeting: randomUUID(),
  eventMeeting: randomUUID(),
  meetingOption: randomUUID(),
  eventMeetingOption: randomUUID(),
  meetingRsvp: randomUUID(),
  eventMeetingRsvp: randomUUID(),
  shoppingItem: randomUUID(),
  activeYearShoppingItem: randomUUID(),
  task: randomUUID(),
  childTask: randomUUID(),
  unmappedYearChildTask: randomUUID(),
  taskComment: randomUUID(),
  childTaskComment: randomUUID(),
  menuItem: randomUUID(),
  menuIngredient: randomUUID(),
  kitchenNote: randomUUID(),
  shelter: randomUUID(),
  invalidPayerShelter: randomUUID(),
  shelterAssignment: randomUUID(),
  shelterPayerRequest: randomUUID(),
  sapAllocation: randomUUID(),
  sapAssignment: randomUUID(),
  sapDayAllocation: randomUUID(),
  bikeType: randomUUID(),
  bikeInventory: randomUUID(),
  bikeRental: `00000000-0000-4000-8000-${randomUUID().slice(-12)}`,
  overlappingBikeRental: `ffffffff-ffff-4fff-bfff-${randomUUID().slice(-12)}`,
  commitment: randomUUID(),
  memberCommitment: randomUUID(),
  addOn: randomUUID(),
  memberAddOn: randomUUID(),
};
const year = 2037;
const completedAt = "2037-08-01T12:30:00.000Z";

describe.skipIf(!client)("event logistics backfill", () => {
  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_requirement_completions WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_requirements WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_checklist_progress WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_custom_checklist_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_add_ons WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.commitments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.add_ons WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.task_comments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.tasks WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_ingredients WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.kitchen_daily_notes WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelter_payer_requests WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.sap_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.sap_allocations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.sap_day_allocations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE id = ${ids.foreignDocument}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shopping_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.meeting_rsvps WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.meeting_date_options WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.meetings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shift_signups WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shifts WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shift_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.legacy_camp_year_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.checklist_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.checklist_categories WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.foreignOrg}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.foreignOrg}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.user}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.unparticipatingUser}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.foreignProfile}`;
    });
    await client.end();
  });

  it("maps event operations, snapshots reusable checklist content, preserves completions and blocks ambiguous rows", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Synthetic Logistics Camp', ${`event-logistics-${ids.org}`})`;
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.foreignOrg}, 'Synthetic Other Organization', ${`event-logistics-other-${ids.foreignOrg}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES
        (${ids.user}, ${`logistics-${ids.user}@events.invalid`}),
        (${ids.unparticipatingUser}, ${`logistics-${ids.unparticipatingUser}@events.invalid`}),
        (${ids.foreignProfile}, ${`logistics-${ids.foreignProfile}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES
          (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active'),
          (${ids.unparticipatingUser}, ${ids.org}, ${ids.unparticipatingUser}, ${ids.unparticipatingUser.slice(0, 12)}, 'member', 'active'),
          (${ids.foreignProfile}, ${ids.foreignOrg}, ${ids.foreignProfile}, ${ids.foreignProfile.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.documents (id, org_id, name, document_type, year)
        VALUES (${ids.foreignDocument}, ${ids.foreignOrg}, 'Foreign waiver', 'waiver', ${year})`;
      await tx`INSERT INTO public.camp_years (org_id, year, status)
        VALUES (${ids.org}, ${year}, 'finalized'), (${ids.org}, ${year + 1}, 'finalized')`;
      await tx`INSERT INTO public.member_camp_years (id, org_id, user_id, year, attendance_response)
        VALUES (${ids.participation}, ${ids.org}, ${ids.user}, ${year}, 'attending'),
          (${ids.secondParticipation}, ${ids.org}, ${ids.user}, ${year + 1}, 'attending')`;
      await tx`INSERT INTO public.checklist_categories (id, org_id, name, sort_order)
        VALUES (${ids.category}, ${ids.org}, 'Orientation', 1)`;
      await tx`INSERT INTO public.checklist_items (id, org_id, category_id, name, notes, priority, sort_order)
        VALUES (${ids.item}, ${ids.org}, ${ids.category}, 'Review safety plan', 'Read the event safety plan', 'must', 3),
          (${ids.invalidChecklist}, ${ids.org}, ${ids.category}, '   ', NULL, 'must', 4),
          (${ids.conflictItem}, ${ids.org}, ${ids.category}, 'Confirm event plan', NULL, 'must', 5),
          (${ids.missingTimestampItem}, ${ids.org}, ${ids.category}, 'Confirm emergency plan', NULL, 'must', 6)`;
      await tx`UPDATE public.checklist_items SET first_timer_only = true WHERE id = ${ids.item}`;
      await tx`INSERT INTO public.member_checklist_progress (id, org_id, user_id, item_id, year, completed, created_at, updated_at)
        VALUES (${ids.progress}, ${ids.org}, ${ids.user}, ${ids.item}, ${year}, true, ${completedAt}, ${completedAt})`;
      await tx`INSERT INTO public.member_checklist_progress (id, org_id, user_id, item_id, year, completed, created_at, updated_at)
        VALUES (${ids.conflictingProgress}, ${ids.org}, ${ids.user}, ${ids.conflictItem}, ${year}, true, ${completedAt}, ${completedAt}),
          (${ids.missingTimestampProgress}, ${ids.org}, ${ids.user}, ${ids.missingTimestampItem}, ${year}, true, NULL, NULL),
          (${ids.recoverableProgress}, ${ids.org}, ${ids.user}, ${ids.invalidChecklist}, ${year}, true, ${completedAt}, ${completedAt})`;
      await tx`INSERT INTO public.member_custom_checklist_items (
        id, org_id, user_id, category_id, year, name, completed, created_at, updated_at
      ) VALUES (
        ${ids.customChecklist}, ${ids.org}, ${ids.user}, ${ids.category}, ${year}, 'Bring a radio', true,
        ${completedAt}, ${completedAt}
      )`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${ids.shiftType}, ${ids.org}, 'Build crew')`;
      await tx`INSERT INTO public.shifts (id, org_id, shift_type_id, shift_date, year)
        VALUES (${ids.shift}, ${ids.org}, ${ids.shiftType}, '2037-08-20', ${year}),
          (${ids.actorTestShift}, ${ids.org}, ${ids.shiftType}, '2037-08-21', ${year})`;
      await tx`INSERT INTO public.shift_signups (id, org_id, shift_id, user_id)
        VALUES (${ids.signup}, ${ids.org}, ${ids.shift}, ${ids.user}),
          (${ids.blockedSignup}, ${ids.org}, ${ids.shift}, ${ids.unparticipatingUser})`;
      await tx`INSERT INTO public.meetings (id, org_id, year, title)
        VALUES (${ids.meeting}, ${ids.org}, ${year}, 'Organization board meeting'),
          (${ids.eventMeeting}, ${ids.org}, ${year}, 'Annual event planning meeting')`;
      await tx`INSERT INTO public.meeting_date_options (id, org_id, meeting_id, starts_at)
        VALUES (${ids.meetingOption}, ${ids.org}, ${ids.meeting}, '2037-08-01T10:00:00Z'),
          (${ids.eventMeetingOption}, ${ids.org}, ${ids.eventMeeting}, '2037-08-02T10:00:00Z')`;
      await tx`INSERT INTO public.meeting_rsvps (id, org_id, meeting_id, date_option_id, user_id)
        VALUES (${ids.meetingRsvp}, ${ids.org}, ${ids.meeting}, ${ids.meetingOption}, ${ids.user}),
          (${ids.eventMeetingRsvp}, ${ids.org}, ${ids.eventMeeting}, ${ids.eventMeetingOption}, ${ids.user})`;
      await tx`INSERT INTO public.shopping_items (id, org_id, title, year)
        VALUES (${ids.shoppingItem}, ${ids.org}, 'Water delivery', ${year})`;
      await tx`INSERT INTO public.tasks (id, org_id, title, year, parent_task_id, assignee_id)
        VALUES (${ids.task}, ${ids.org}, 'Prepare camp', ${year}, NULL, NULL),
          (${ids.childTask}, ${ids.org}, 'Check water', ${year + 1}, ${ids.task}, ${ids.unparticipatingUser}),
          (${ids.unmappedYearChildTask}, ${ids.org}, 'Find regional permit', ${year + 2}, ${ids.task}, NULL)`;
      await tx`INSERT INTO public.task_comments (id, org_id, task_id, user_id, content)
        VALUES (${ids.taskComment}, ${ids.org}, ${ids.task}, ${ids.user}, 'Water confirmed')`;
      await tx`INSERT INTO public.task_comments (id, org_id, task_id, user_id, content)
        VALUES (${ids.childTaskComment}, ${ids.org}, ${ids.childTask}, ${ids.unparticipatingUser}, 'I can handle this')`;
      await tx`INSERT INTO public.menu_items (id, org_id, year, date, meal_type, name)
        VALUES (${ids.menuItem}, ${ids.org}, ${year}, '2037-08-20', 'dinner', 'Camp dinner')`;
      await tx`INSERT INTO public.menu_ingredients (id, org_id, menu_item_id, ingredient)
        VALUES (${ids.menuIngredient}, ${ids.org}, ${ids.menuItem}, 'Rice')`;
      await tx`INSERT INTO public.kitchen_daily_notes (id, org_id, year, date, headcount_estimate)
        VALUES (${ids.kitchenNote}, ${ids.org}, ${year}, '2037-08-20', 10)`;
      await tx`UPDATE public.kitchen_daily_notes SET created_by = ${ids.foreignProfile} WHERE id = ${ids.kitchenNote}`;
      await tx`INSERT INTO public.shelters (id, org_id, shelter_type, year, owner_user_id)
        VALUES (${ids.shelter}, ${ids.org}, 'tent', ${year}, ${ids.user})`;
      await tx`INSERT INTO public.shelters (id, org_id, shelter_type, year, owner_user_id, rv_dues_payer_user_id)
        VALUES (${ids.invalidPayerShelter}, ${ids.org}, 'rv', ${year}, ${ids.user}, ${ids.foreignProfile})`;
      await tx`INSERT INTO public.shelter_assignments (id, org_id, shelter_id, user_id, is_owner, invited_by)
        VALUES (${ids.shelterAssignment}, ${ids.org}, ${ids.shelter}, ${ids.user}, true, ${ids.foreignProfile})`;
      await tx`INSERT INTO public.shelter_payer_requests (id, org_id, requester_id, payer_id, year)
        VALUES (${ids.shelterPayerRequest}, ${ids.org}, ${ids.user}, ${ids.foreignProfile}, ${year})`;
      await tx`INSERT INTO public.sap_allocations (id, org_id, year, total_allocated)
        VALUES (${ids.sapAllocation}, ${ids.org}, ${year}, 2)`;
      await tx`INSERT INTO public.sap_assignments (id, org_id, user_id, year)
        VALUES (${ids.sapAssignment}, ${ids.org}, ${ids.user}, ${year})`;
      await tx`INSERT INTO public.sap_day_allocations (id, org_id, year, access_date, slots_available)
        VALUES (${ids.sapDayAllocation}, ${ids.org}, ${year}, '2037-08-20', 2)`;
      await tx`INSERT INTO public.bike_types (id, org_id, name)
        VALUES (${ids.bikeType}, ${ids.org}, ${`Logistics test bike ${ids.bikeType}`})`;
      await tx`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id)
        VALUES (${ids.bikeInventory}, ${ids.org}, ${`LOGISTICS-${ids.bikeInventory}`}, ${ids.bikeType})`;
      await tx`INSERT INTO public.bike_rentals (id, org_id, member_id, bike_id, type_id, year, waiver_document_id)
        VALUES (${ids.bikeRental}, ${ids.org}, ${ids.user}, ${ids.bikeInventory}, ${ids.bikeType}, ${year}, ${ids.foreignDocument}),
          (${ids.overlappingBikeRental}, ${ids.org}, ${ids.user}, ${ids.bikeInventory}, ${ids.bikeType}, ${year + 1}, NULL)`;
      await tx`INSERT INTO public.commitments (id, org_id, name, display_name, data_type)
        VALUES (${ids.commitment}, ${ids.org}, 'meal-shifts', 'Meal shifts', 'integer')`;
      await tx`INSERT INTO public.member_commitments (id, org_id, member_id, commitment_id, value, year)
        VALUES (${ids.memberCommitment}, ${ids.org}, ${ids.user}, ${ids.commitment}, '2'::jsonb, ${year})`;
      await tx`INSERT INTO public.add_ons (id, org_id, name, display_name, purchase_method)
        VALUES (${ids.addOn}, ${ids.org}, 'radio', 'Radio', 'none')`;
      await tx`INSERT INTO public.member_add_ons (id, org_id, member_id, add_on_id, status, source, year)
        VALUES (${ids.memberAddOn}, ${ids.org}, ${ids.user}, ${ids.addOn}, 'purchased', 'admin_attestation', ${year})`;
    });

    await client.begin(async (tx) => {
      await tx`SET LOCAL session_replication_role = replica`;
      await tx`INSERT INTO public.shift_signups (id, org_id, shift_id, user_id, signed_up_by_user_id)
        VALUES (${ids.invalidActorSignup}, ${ids.org}, ${ids.actorTestShift}, ${ids.user}, ${randomUUID()})`;
    });
    const eventRun = await backfillCanonicalEvents(client, true);
    const eventId = await client<{ id: string }[]>`
      SELECT target_event_id AS id FROM public.event_migration_mappings
      WHERE source_table = 'camp_years' AND org_id = ${ids.org} AND source_key = ${String(year)}`;
    const secondEventId = await client<{ id: string }[]>`
      SELECT target_event_id AS id FROM public.event_migration_mappings
      WHERE source_table = 'camp_years' AND org_id = ${ids.org} AND source_key = ${String(year + 1)}`;
    expect(eventId).toHaveLength(1);
    expect(secondEventId).toHaveLength(1);
    expect(
      await client`SELECT rental.waiver_document_id, document.org_id AS document_org_id
        FROM public.bike_rentals rental JOIN public.documents document ON document.id = rental.waiver_document_id
        WHERE rental.id = ${ids.bikeRental}`,
    ).toEqual([{ waiver_document_id: ids.foreignDocument, document_org_id: ids.foreignOrg }]);
    expect(fixtureOrgReport(eventRun, ids.org).unresolvedMappings).toBe(0);
    await client`UPDATE public.events SET start_date = '2037-08-20', end_date = '2037-08-21', timezone = 'America/Los_Angeles'
      WHERE org_id = ${ids.org} AND id IN (${eventId[0]?.id}, ${secondEventId[0]?.id})`;
    await client`UPDATE public.meetings SET event_id = ${secondEventId[0]?.id} WHERE id = ${ids.eventMeeting}`;
    await client`UPDATE public.member_checklist_progress SET event_id = ${secondEventId[0]?.id}
      WHERE id = ${ids.conflictingProgress}`;

    const dryRun = await backfillEventLogistics(client, false);
    const fixture = (report: Awaited<ReturnType<typeof backfillEventLogistics>>) => fixtureOrgReport(report, ids.org);
    expect(fixture(dryRun).unresolvedMappings).toBeGreaterThan(0);
    expect(await client`SELECT event_id FROM public.shifts WHERE id = ${ids.shift}`).toEqual([{ event_id: null }]);
    expect(
      await client`SELECT count(*)::int AS count FROM public.event_requirements
        WHERE org_id = ${ids.org} AND event_id = ${eventId[0]?.id}`,
    ).toEqual([{ count: 0 }]);

    const firstRun = await backfillEventLogistics(client, true);
    expect(fixture(firstRun).mappings.tasks).toEqual({ mapped: 0, unresolved: 3, excluded: 0 });
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'tasks' AND org_id = ${ids.org} AND source_key = ${ids.task}`,
    ).toEqual([{ blocking_reason: "task_subtree_actor_missing_same_event_participation" }]);
    expect(fixture(firstRun).mappings.shifts).toEqual({ mapped: 2, unresolved: 0, excluded: 0 });
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'shelter_payer_requests' AND org_id = ${ids.org} AND source_key = ${ids.shelterPayerRequest}`,
    ).toEqual([{ blocking_reason: "profile_reference_missing_or_cross_org" }]);
    expect(fixture(firstRun).mappings.bike_rentals.mapped + fixture(firstRun).mappings.bike_rentals.unresolved).toBe(2);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'bike_rentals' AND org_id = ${ids.org} AND source_key = ${ids.bikeRental}`,
    ).toEqual([{ blocking_reason: "document_reference_missing_or_cross_org" }]);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'kitchen_daily_notes' AND org_id = ${ids.org} AND source_key = ${ids.kitchenNote}`,
    ).toEqual([{ blocking_reason: "profile_reference_missing_or_cross_org" }]);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'shelters' AND org_id = ${ids.org} AND source_key = ${ids.invalidPayerShelter}`,
    ).toEqual([{ blocking_reason: "profile_reference_missing_or_cross_org" }]);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
        WHERE source_table = 'shelter_assignments' AND org_id = ${ids.org} AND source_key = ${ids.shelterAssignment}`,
    ).toEqual([{ blocking_reason: "profile_reference_missing_or_cross_org" }]);
    expect(fixture(firstRun).mappings.shift_signups).toEqual({ mapped: 1, unresolved: 2, excluded: 0 });
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'shift_signups' AND org_id = ${ids.org} AND source_key = ${ids.invalidActorSignup}`,
    ).toEqual([{ blocking_reason: "signup_actor_missing_or_cross_org" }]);
    expect(fixture(firstRun).mappings.meetings).toEqual({ mapped: 1, unresolved: 1, excluded: 0 });
    expect(fixture(firstRun).mappings.meeting_date_options).toEqual({ mapped: 1, unresolved: 1, excluded: 0 });
    expect(fixture(firstRun).mappings.meeting_rsvps).toEqual({ mapped: 1, unresolved: 1, excluded: 0 });
    expect(fixture(firstRun).requirements).toEqual({ mapped: 6, unresolved: 2 });
    expect(fixture(firstRun).unresolvedMappings).toBeGreaterThan(0);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'tasks' AND org_id = ${ids.org} AND source_key = ${ids.unmappedYearChildTask}`,
    ).toEqual([{ blocking_reason: "parent_event_scope_unresolved" }]);
    expect(await client`SELECT event_id FROM public.tasks WHERE id = ${ids.unmappedYearChildTask}`).toEqual([
      { event_id: null },
    ]);
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'tasks' AND org_id = ${ids.org} AND source_key = ${ids.unmappedYearChildTask}`,
    ).toEqual([{ blocking_reason: "parent_event_scope_unresolved" }]);
    expect(await client`SELECT event_id FROM public.tasks WHERE id = ${ids.unmappedYearChildTask}`).toEqual([
      { event_id: null },
    ]);
    expect(
      await client`SELECT blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'tasks' AND org_id = ${ids.org} AND source_key = ${ids.childTask}`,
    ).toEqual([{ blocking_reason: "parent_event_scope_unresolved" }]);
    expect(await client`SELECT event_id FROM public.shifts WHERE id = ${ids.shift}`).toEqual([
      { event_id: eventId[0]?.id },
    ]);
    expect(await client`SELECT event_id FROM public.shift_signups WHERE id = ${ids.signup}`).toEqual([
      { event_id: eventId[0]?.id },
    ]);
    expect(await client`SELECT event_id FROM public.shift_signups WHERE id = ${ids.blockedSignup}`).toEqual([
      { event_id: null },
    ]);
    expect(
      await client`SELECT event_id, completed FROM public.member_checklist_progress WHERE id = ${ids.progress}`,
    ).toEqual([{ event_id: eventId[0]?.id, completed: true }]);
    const completionProvenance = await client<{ source_snapshot: Record<string, string | null> | null }[]>`
      SELECT source_snapshot FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org} AND source_key = ${ids.progress}`;
    expect(completionProvenance[0]?.source_snapshot).toEqual({
      created_at: new Date(completedAt).toISOString().replace(".000Z", "+00:00"),
      updated_at: new Date(completedAt).toISOString().replace(".000Z", "+00:00"),
    });
    const customChecklistProvenance = await client<{ source_snapshot: Record<string, string | null> | null }[]>`
      SELECT source_snapshot FROM public.event_migration_mappings
      WHERE source_table = 'member_custom_checklist_items' AND org_id = ${ids.org} AND source_key = ${ids.customChecklist}`;
    expect(customChecklistProvenance[0]?.source_snapshot).toEqual({
      created_at: new Date(completedAt).toISOString().replace(".000Z", "+00:00"),
      updated_at: new Date(completedAt).toISOString().replace(".000Z", "+00:00"),
    });
    expect(
      await client`SELECT event_id, completed FROM public.member_custom_checklist_items WHERE id = ${ids.customChecklist}`,
    ).toEqual([{ event_id: eventId[0]?.id, completed: true }]);
    expect(
      await client`SELECT id, title, description, required, first_timer_only, completion_mode, template_version
      FROM public.event_requirements WHERE org_id = ${ids.org} AND event_id = ${eventId[0]?.id}`,
    ).toEqual(
      expect.arrayContaining([
        {
          id: expect.any(String),
          title: "Review safety plan",
          description: "Read the event safety plan",
          required: true,
          first_timer_only: true,
          completion_mode: "self_attest",
          template_version: 1,
        },
      ]),
    );
    expect(
      await client`SELECT id, profile_id, requirement_version, completed_at FROM public.event_requirement_completions
      WHERE org_id = ${ids.org} AND event_id = ${eventId[0]?.id}`,
    ).toEqual([{ id: ids.progress, profile_id: ids.user, requirement_version: 1, completed_at: expect.any(Date) }]);
    const completionTimestamp =
      await client`SELECT completed_at FROM public.event_requirement_completions WHERE id = ${ids.progress}`;
    expect(new Date(String(completionTimestamp[0]?.completed_at)).toISOString()).toBe(completedAt);
    await client`UPDATE public.event_requirement_completions SET completed_at = '2037-08-01T12:30:00.000456Z'::timestamptz
      WHERE id = ${ids.progress}`;
    expect(
      await client`SELECT completed_at = ${completedAt}::timestamptz AS matches FROM public.event_requirement_completions WHERE id = ${ids.progress}`,
    ).toEqual([{ matches: false }]);
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org} AND source_key = ${ids.progress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_target_conflict" }]);
    await client`UPDATE public.event_requirement_completions SET completed_at = ${completedAt} WHERE id = ${ids.progress}`;
    await client`UPDATE public.member_checklist_progress SET completed = false WHERE id = ${ids.progress}`;
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org} AND source_key = ${ids.progress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_target_conflict" }]);
    await client`UPDATE public.member_checklist_progress SET completed = NULL WHERE id = ${ids.progress}`;
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org} AND source_key = ${ids.progress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_target_conflict" }]);
    await client`UPDATE public.member_checklist_progress SET completed = true WHERE id = ${ids.progress}`;
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT count(*)::int AS count FROM public.event_requirement_completions
      WHERE id IN (${ids.conflictingProgress}, ${ids.missingTimestampProgress}, ${ids.recoverableProgress})`,
    ).toEqual([{ count: 0 }]);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org}
        AND source_key = ${ids.missingTimestampProgress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_timestamp_missing" }]);

    await client`INSERT INTO public.event_requirement_completions (
      id, org_id, event_id, requirement_id, profile_id, requirement_version, completed_at
    ) SELECT ${ids.missingTimestampProgress}, ${ids.org}, ${eventId[0]?.id}, id, ${ids.user}, 1, now()
      FROM public.event_requirements WHERE org_id = ${ids.org} AND event_id = ${eventId[0]?.id}
        AND template_item_id = ${ids.missingTimestampItem}`;
    await backfillEventLogistics(client, true);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org}
        AND source_key = ${ids.missingTimestampProgress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_timestamp_missing" }]);

    await withLegacyAnnualSeed(
      client,
      (tx) => tx`INSERT INTO public.member_camp_years (id, org_id, user_id, year, attendance_response)
      VALUES (${ids.unparticipatingParticipation}, ${ids.org}, ${ids.unparticipatingUser}, ${year}, 'attending')`,
    );
    await client`UPDATE public.shift_signups SET signed_up_by_user_id = ${ids.unparticipatingUser}
      WHERE id = ${ids.invalidActorSignup}`;
    await backfillCanonicalEvents(client, true);
    await client`UPDATE public.events SET start_date = '2038-08-20', end_date = '2038-08-21'
      WHERE org_id = ${ids.org} AND id = ${secondEventId[0]?.id}`;
    await client`UPDATE public.tasks SET year = ${year} WHERE id = ${ids.childTask}`;
    await client`UPDATE public.tasks SET year = ${year} WHERE id = ${ids.unmappedYearChildTask}`;
    await client`UPDATE public.shelter_payer_requests SET payer_id = ${ids.unparticipatingUser} WHERE id = ${ids.shelterPayerRequest}`;
    await client`UPDATE public.shelters SET rv_dues_payer_user_id = NULL WHERE id = ${ids.invalidPayerShelter}`;
    await client`UPDATE public.shelter_assignments SET invited_by = ${ids.user} WHERE id = ${ids.shelterAssignment}`;
    await client`UPDATE public.kitchen_daily_notes SET created_by = ${ids.user} WHERE id = ${ids.kitchenNote}`;
    await client`UPDATE public.bike_rentals SET waiver_document_id = NULL WHERE id = ${ids.bikeRental}`;
    await client`UPDATE public.checklist_items SET name = 'Review safety plan' WHERE id = ${ids.invalidChecklist}`;
    await client`UPDATE public.member_checklist_progress SET year = ${year + 1}
      WHERE id = ${ids.conflictingProgress}`;
    await client`UPDATE public.event_migration_mappings SET status = 'excluded', target_event_id = NULL,
      blocking_reason = 'organization_wide_meeting'
      WHERE source_table = 'meetings' AND org_id = ${ids.org} AND source_key = ${ids.meeting}`;

    const secondRun = await backfillEventLogistics(client, true);
    expect(fixture(secondRun).mappings.tasks).toEqual({ mapped: 3, unresolved: 0, excluded: 0 });
    expect(fixture(secondRun).mappings.shift_signups).toEqual({ mapped: 3, unresolved: 0, excluded: 0 });
    expect(fixture(secondRun).mappings.bike_rentals).toEqual({ mapped: 2, unresolved: 0, excluded: 0 });
    expect(fixture(secondRun).mappings.meetings).toEqual({ mapped: 1, unresolved: 0, excluded: 1 });
    expect(fixture(secondRun).mappings.meeting_date_options).toEqual({ mapped: 1, unresolved: 0, excluded: 1 });
    expect(fixture(secondRun).mappings.meeting_rsvps).toEqual({ mapped: 1, unresolved: 0, excluded: 1 });
    for (const [table, id] of [
      ["shopping_items", ids.shoppingItem],
      ["tasks", ids.task],
      ["tasks", ids.childTask],
      ["tasks", ids.unmappedYearChildTask],
      ["task_comments", ids.taskComment],
      ["menu_items", ids.menuItem],
      ["menu_ingredients", ids.menuIngredient],
      ["kitchen_daily_notes", ids.kitchenNote],
      ["shelters", ids.shelter],
      ["shelter_assignments", ids.shelterAssignment],
      ["shelter_payer_requests", ids.shelterPayerRequest],
      ["sap_allocations", ids.sapAllocation],
      ["sap_assignments", ids.sapAssignment],
      ["sap_day_allocations", ids.sapDayAllocation],
      ["bike_rentals", ids.bikeRental],
      ["member_commitments", ids.memberCommitment],
      ["member_add_ons", ids.memberAddOn],
    ] as const) {
      const row = await client`SELECT event_id FROM ${client(table)} WHERE id = ${id}`;
      expect(row[0]?.event_id, `${table}/${id}`).toBe(eventId[0]?.id);
    }
    expect(fixture(secondRun).unresolvedMappings).toBe(1);
    const completionAfterRetry =
      await client`SELECT completed_at FROM public.event_requirement_completions WHERE id = ${ids.progress}`;
    expect(new Date(String(completionAfterRetry[0]?.completed_at)).toISOString()).toBe(completedAt);
    expect(
      await client`SELECT count(*)::int AS count FROM public.event_requirements
      WHERE org_id = ${ids.org} AND event_id = ${eventId[0]?.id} AND template_item_id = ${ids.item}`,
    ).toEqual([{ count: 1 }]);

    await withLegacyAnnualSeed(
      client,
      (tx) => tx`INSERT INTO public.camp_years (org_id, year, status)
      VALUES (${ids.org}, ${year + 2}, 'finalized')`,
    );
    await client`INSERT INTO public.event_migration_mappings (
      source_table, source_key, org_id, target_table, target_event_id, status, blocking_reason, source_fingerprint
    ) VALUES ('camp_years', ${String(year + 2)}, ${ids.org}, 'events', ${eventId[0]?.id},
      'unresolved', 'active_year_candidate', 'active-year-fixture')`;
    await client`INSERT INTO public.shopping_items (id, org_id, title, year)
      VALUES (${ids.activeYearShoppingItem}, ${ids.org}, 'Active year must remain unresolved', ${year + 2})`;
    await backfillEventLogistics(client, true);
    expect(await client`SELECT event_id FROM public.shopping_items WHERE id = ${ids.activeYearShoppingItem}`).toEqual([
      { event_id: null },
    ]);
    expect(
      await client`SELECT status, blocking_reason, target_event_id FROM public.event_migration_mappings
      WHERE source_table = 'shopping_items' AND org_id = ${ids.org} AND source_key = ${ids.activeYearShoppingItem}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "camp_year_event_mapping_missing", target_event_id: null }]);
    expect(
      await client`SELECT count(*)::int AS count FROM public.event_requirement_completions
      WHERE id = ${ids.conflictingProgress}`,
    ).toEqual([{ count: 1 }]);
    const recoveredCompletion = await client`SELECT completed_at FROM public.event_requirement_completions
      WHERE id = ${ids.recoverableProgress}`;
    expect(new Date(String(recoveredCompletion[0]?.completed_at)).toISOString()).toBe(completedAt);
    expect(
      await client`SELECT status, blocking_reason FROM public.event_migration_mappings
      WHERE source_table = 'member_checklist_progress' AND org_id = ${ids.org}
        AND source_key = ${ids.missingTimestampProgress}`,
    ).toEqual([{ status: "unresolved", blocking_reason: "completion_timestamp_missing" }]);
  });
});
