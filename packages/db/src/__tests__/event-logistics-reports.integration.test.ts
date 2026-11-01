// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import {
  getEventKitchenAllergyAlerts,
  getEventKitchenIngredientNeeds,
  getEventRvAmperageTotals,
  getEventShelterOccupancy,
  getEventShelterTypeDistribution,
  getEventTshirtSizeTotals,
} from "../queries/event-reports";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_LOGISTICS_REPORT_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_LOGISTICS_REPORT_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  sameNameMemberA: randomUUID(),
  sameNameMemberB: randomUUID(),
  epipenOnlyNullMember: randomUUID(),
  epipenOnlyNoneMember: randomUUID(),
  pendingRestrictionMember: randomUUID(),
  notAttendingRestrictionMember: randomUUID(),
  noArrivalRestrictionMember: randomUUID(),
  noneRestrictionMember: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherEvent: randomUUID(),
  mainShelter: randomUUID(),
  regionalShelter: randomUUID(),
  otherShelter: randomUUID(),
  mainMenu: randomUUID(),
  regionalMenu: randomUUID(),
  otherMenu: randomUUID(),
  confirmedAssignment: randomUUID(),
  invitedAssignment: randomUUID(),
  sameNameAssignmentA: randomUUID(),
  sameNameAssignmentB: randomUUID(),
};

describe.skipIf(!client)("event logistics report projections", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shelter_assignments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.shelters WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.menu_items WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.event_participations WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("keeps same-year event menus and confirmed shelter occupancy separate", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Event Logistics', ${`event-logistics-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Logistics', ${`event-logistics-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', '2037-09-01', '2037-09-03', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', '2037-06-01', '2037-06-03', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Event', 'published', '2037-06-01', '2037-06-03', 'UTC')`;
      await tx`INSERT INTO public.profiles
        (id, org_id, referral_code, email, first_name, role, status, has_epipen, tshirt_size) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, ${`${ids.admin}@events.invalid`}, 'Admin', 'admin', 'active', true, 'M'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, ${`${ids.member}@events.invalid`}, 'Member', 'member', 'active', false, 'L'),
        (${ids.sameNameMemberA}, ${ids.org}, ${ids.sameNameMemberA.slice(0, 12)}, ${`${ids.sameNameMemberA}@events.invalid`}, 'Occupant', 'member', 'active', false, 'M'),
        (${ids.sameNameMemberB}, ${ids.org}, ${ids.sameNameMemberB.slice(0, 12)}, ${`${ids.sameNameMemberB}@events.invalid`}, 'Occupant', 'member', 'active', false, 'XL'),
        (${ids.epipenOnlyNullMember}, ${ids.org}, ${ids.epipenOnlyNullMember.slice(0, 12)}, ${`${ids.epipenOnlyNullMember}@events.invalid`}, 'EpiPen Only', 'member', 'active', true, NULL),
        (${ids.epipenOnlyNoneMember}, ${ids.org}, ${ids.epipenOnlyNoneMember.slice(0, 12)}, ${`${ids.epipenOnlyNoneMember}@events.invalid`}, 'EpiPen None', 'member', 'active', true, NULL),
        (${ids.pendingRestrictionMember}, ${ids.org}, ${ids.pendingRestrictionMember.slice(0, 12)}, ${`${ids.pendingRestrictionMember}@events.invalid`}, 'Pending', 'member', 'active', false, NULL),
        (${ids.notAttendingRestrictionMember}, ${ids.org}, ${ids.notAttendingRestrictionMember.slice(0, 12)}, ${`${ids.notAttendingRestrictionMember}@events.invalid`}, 'Not Attending', 'member', 'active', false, NULL),
        (${ids.noArrivalRestrictionMember}, ${ids.org}, ${ids.noArrivalRestrictionMember.slice(0, 12)}, ${`${ids.noArrivalRestrictionMember}@events.invalid`}, 'No Arrival', 'member', 'active', false, NULL),
        (${ids.noneRestrictionMember}, ${ids.org}, ${ids.noneRestrictionMember.slice(0, 12)}, ${`${ids.noneRestrictionMember}@events.invalid`}, 'No Restrictions', 'member', 'active', false, NULL)`;
      await tx`INSERT INTO public.event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date, dietary_restrictions)
        VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.admin}, 'confirmed', 'attending', '2037-09-01', '2037-09-03', ARRAY['vegan', 'nut_allergy']),
        (${ids.org}, ${ids.mainEvent}, ${ids.member}, 'confirmed', 'attending', '2037-09-01', '2037-09-03', ARRAY['vegan']),
        (${ids.org}, ${ids.mainEvent}, ${ids.sameNameMemberA}, 'confirmed', 'attending', '2037-09-01', '2037-09-03', ARRAY['gluten_free']),
        (${ids.org}, ${ids.mainEvent}, ${ids.sameNameMemberB}, 'confirmed', 'attending', '2037-09-01', '2037-09-03', NULL),
        (${ids.org}, ${ids.mainEvent}, ${ids.epipenOnlyNullMember}, 'confirmed', 'attending', '2037-09-02', '2037-09-03', NULL),
        (${ids.org}, ${ids.mainEvent}, ${ids.epipenOnlyNoneMember}, 'confirmed', 'attending', '2037-09-03', '2037-09-03', ARRAY['none']),
        (${ids.org}, ${ids.mainEvent}, ${ids.pendingRestrictionMember}, 'pending', 'attending', '2037-09-01', '2037-09-03', ARRAY['pending_allergy']),
        (${ids.org}, ${ids.mainEvent}, ${ids.notAttendingRestrictionMember}, 'confirmed', 'not_attending', '2037-09-01', '2037-09-03', ARRAY['not_attending_allergy']),
        (${ids.org}, ${ids.mainEvent}, ${ids.noArrivalRestrictionMember}, 'confirmed', 'attending', NULL, '2037-09-03', ARRAY['unknown_arrival_allergy']),
        (${ids.org}, ${ids.mainEvent}, ${ids.noneRestrictionMember}, 'confirmed', 'attending', '2037-09-01', '2037-09-03', ARRAY['none']),
        (${ids.org}, ${ids.regionalEvent}, ${ids.member}, 'confirmed', 'attending', '2037-06-01', '2037-06-03', ARRAY['vegetarian'])`;
      await tx`INSERT INTO public.menu_items (id, org_id, event_id, year, date, meal_type, name, per_capita_quantity) VALUES
        (${ids.mainMenu}, ${ids.org}, ${ids.mainEvent}, NULL, '2037-09-02', 'dinner', 'Main stew', 0.5),
        (${ids.regionalMenu}, ${ids.org}, ${ids.regionalEvent}, NULL, '2037-06-02', 'dinner', 'Regional stew', 2),
        (${ids.otherMenu}, ${ids.otherOrg}, ${ids.otherEvent}, NULL, '2037-06-02', 'dinner', 'Other stew', 9)`;
      await tx`INSERT INTO public.shelters (id, org_id, event_id, year, name, shelter_type, rv_length_ft, rv_amperage, owner_user_id, max_occupants) VALUES
        (${ids.mainShelter}, ${ids.org}, ${ids.mainEvent}, NULL, 'Main RV', 'rv', 28, 50, ${ids.admin}, 3),
        (${ids.regionalShelter}, ${ids.org}, ${ids.regionalEvent}, NULL, 'Regional tent', 'tent', NULL, NULL, ${ids.member}, 2),
        (${ids.otherShelter}, ${ids.otherOrg}, ${ids.otherEvent}, NULL, 'Other tent', 'tent', NULL, NULL, NULL, 2)`;
      await tx`INSERT INTO public.shelter_assignments (id, org_id, event_id, shelter_id, user_id, status) VALUES
        (${ids.confirmedAssignment}, ${ids.org}, ${ids.mainEvent}, ${ids.mainShelter}, ${ids.admin}, 'confirmed'),
        (${ids.invitedAssignment}, ${ids.org}, ${ids.mainEvent}, ${ids.mainShelter}, ${ids.member}, 'invited'),
        (${ids.sameNameAssignmentA}, ${ids.org}, ${ids.mainEvent}, ${ids.mainShelter}, ${ids.sameNameMemberA}, 'confirmed'),
        (${ids.sameNameAssignmentB}, ${ids.org}, ${ids.mainEvent}, ${ids.mainShelter}, ${ids.sameNameMemberB}, 'confirmed')`;
    });

    await expect(getEventKitchenIngredientNeeds(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        menuItemId: ids.mainMenu,
        headcount: 6,
        quantityNeeded: "4",
      }),
    ]);
    await expect(getEventKitchenIngredientNeeds(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({
        eventId: ids.regionalEvent,
        menuItemId: ids.regionalMenu,
        headcount: 1,
        quantityNeeded: "2",
      }),
    ]);
    await expect(getEventKitchenIngredientNeeds(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventShelterOccupancy(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        shelterId: ids.mainShelter,
        members: ["Admin", "Occupant", "Occupant"],
        occupantCount: 3,
      }),
    ]);
    await expect(getEventShelterOccupancy(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.regionalEvent, shelterId: ids.regionalShelter, occupantCount: 0 }),
    ]);
    await expect(getEventShelterOccupancy(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventRvAmperageTotals(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        amperage: "50",
        rvCount: 1,
        totalLengthFt: 28,
      }),
    ]);
    await expect(getEventRvAmperageTotals(ids.org, ids.regionalEvent)).resolves.toEqual([]);
    await expect(getEventRvAmperageTotals(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventShelterTypeDistribution(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        shelterType: "rv",
        shelterCount: 1,
        totalCapacity: 3,
        currentOccupants: 3,
      }),
    ]);
    await expect(getEventShelterTypeDistribution(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({
        eventId: ids.regionalEvent,
        shelterType: "tent",
        shelterCount: 1,
        totalCapacity: 2,
        currentOccupants: 0,
      }),
    ]);
    await expect(getEventShelterTypeDistribution(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventKitchenAllergyAlerts(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({
        orgId: ids.org,
        eventId: ids.mainEvent,
        date: "2037-09-01",
        dietaryRestrictions: ["gluten_free", "nut_allergy", "vegan"],
        epipenCount: 1,
        totalWithRestrictions: 3,
      }),
      expect.objectContaining({
        eventId: ids.mainEvent,
        date: "2037-09-02",
        dietaryRestrictions: [],
        epipenCount: 1,
        totalWithRestrictions: 0,
      }),
      expect.objectContaining({
        eventId: ids.mainEvent,
        date: "2037-09-03",
        dietaryRestrictions: [],
        epipenCount: 1,
        totalWithRestrictions: 0,
      }),
    ]);
    await expect(getEventKitchenAllergyAlerts(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.regionalEvent, date: "2037-06-01", dietaryRestrictions: ["vegetarian"] }),
    ]);
    await expect(getEventKitchenAllergyAlerts(ids.org, ids.otherEvent)).resolves.toEqual([]);

    await expect(getEventTshirtSizeTotals(ids.org, ids.mainEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.mainEvent, size: "L", count: 1 }),
      expect.objectContaining({ eventId: ids.mainEvent, size: "M", count: 2 }),
      expect.objectContaining({ eventId: ids.mainEvent, size: "Not specified", count: 4 }),
      expect.objectContaining({ eventId: ids.mainEvent, size: "XL", count: 1 }),
    ]);
    await expect(getEventTshirtSizeTotals(ids.org, ids.regionalEvent)).resolves.toEqual([
      expect.objectContaining({ eventId: ids.regionalEvent, size: "L", count: 1 }),
    ]);
    await expect(getEventTshirtSizeTotals(ids.org, ids.otherEvent)).resolves.toEqual([]);

    const [grants] = await client`
      SELECT has_table_privilege('anon', 'public.event_kitchen_ingredient_needs', 'SELECT') AS anon_kitchen,
        has_table_privilege('authenticated', 'public.event_kitchen_ingredient_needs', 'SELECT') AS authenticated_kitchen,
        has_table_privilege('rls_client', 'public.event_shelter_occupancy', 'SELECT') AS rls_shelters,
        has_table_privilege('anon', 'public.event_rv_amperage_totals', 'SELECT') AS anon_rv,
        has_table_privilege('authenticated', 'public.event_shelter_type_distribution', 'SELECT') AS authenticated_shelter_types,
        has_table_privilege('rls_client', 'public.event_kitchen_allergy_alerts', 'SELECT') AS rls_allergies,
        has_table_privilege('anon', 'public.event_tshirt_size_totals', 'SELECT') AS anon_shirts`;
    expect(grants).toEqual({
      anon_kitchen: false,
      authenticated_kitchen: false,
      rls_shelters: false,
      anon_rv: false,
      authenticated_shelter_types: false,
      rls_allergies: false,
      anon_shirts: false,
    });
  });
});
