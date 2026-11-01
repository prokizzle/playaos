// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { getEventKitchenIngredientNeeds, getEventShelterOccupancy } from "../queries/event-reports";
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
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, email, first_name, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, ${`${ids.admin}@events.invalid`}, 'Admin', 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, ${`${ids.member}@events.invalid`}, 'Member', 'member', 'active'),
        (${ids.sameNameMemberA}, ${ids.org}, ${ids.sameNameMemberA.slice(0, 12)}, ${`${ids.sameNameMemberA}@events.invalid`}, 'Occupant', 'member', 'active'),
        (${ids.sameNameMemberB}, ${ids.org}, ${ids.sameNameMemberB.slice(0, 12)}, ${`${ids.sameNameMemberB}@events.invalid`}, 'Occupant', 'member', 'active')`;
      await tx`INSERT INTO public.event_participations
        (org_id, event_id, profile_id, status, attendance_response, arrival_date, departure_date)
        VALUES
        (${ids.org}, ${ids.mainEvent}, ${ids.admin}, 'confirmed', 'attending', '2037-09-01', '2037-09-03'),
        (${ids.org}, ${ids.mainEvent}, ${ids.member}, 'confirmed', 'attending', '2037-09-01', '2037-09-03'),
        (${ids.org}, ${ids.mainEvent}, ${ids.sameNameMemberA}, 'confirmed', 'attending', '2037-09-01', '2037-09-03'),
        (${ids.org}, ${ids.mainEvent}, ${ids.sameNameMemberB}, 'confirmed', 'attending', '2037-09-01', '2037-09-03'),
        (${ids.org}, ${ids.regionalEvent}, ${ids.member}, 'confirmed', 'attending', '2037-06-01', '2037-06-03')`;
      await tx`INSERT INTO public.menu_items (id, org_id, event_id, year, date, meal_type, name, per_capita_quantity) VALUES
        (${ids.mainMenu}, ${ids.org}, ${ids.mainEvent}, NULL, '2037-09-02', 'dinner', 'Main stew', 0.5),
        (${ids.regionalMenu}, ${ids.org}, ${ids.regionalEvent}, NULL, '2037-06-02', 'dinner', 'Regional stew', 2),
        (${ids.otherMenu}, ${ids.otherOrg}, ${ids.otherEvent}, NULL, '2037-06-02', 'dinner', 'Other stew', 9)`;
      await tx`INSERT INTO public.shelters (id, org_id, event_id, year, name, shelter_type, owner_user_id, max_occupants) VALUES
        (${ids.mainShelter}, ${ids.org}, ${ids.mainEvent}, NULL, 'Main RV', 'rv', ${ids.admin}, 3),
        (${ids.regionalShelter}, ${ids.org}, ${ids.regionalEvent}, NULL, 'Regional tent', 'tent', ${ids.member}, 2),
        (${ids.otherShelter}, ${ids.otherOrg}, ${ids.otherEvent}, NULL, 'Other tent', 'tent', NULL, 2)`;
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
        headcount: 4,
        quantityNeeded: "2",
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

    const [grants] = await client`
      SELECT has_table_privilege('anon', 'public.event_kitchen_ingredient_needs', 'SELECT') AS anon_kitchen,
        has_table_privilege('authenticated', 'public.event_kitchen_ingredient_needs', 'SELECT') AS authenticated_kitchen,
        has_table_privilege('rls_client', 'public.event_shelter_occupancy', 'SELECT') AS rls_shelters`;
    expect(grants).toEqual({ anon_kitchen: false, authenticated_kitchen: false, rls_shelters: false });
  });
});
