// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { listBudgetItems } from "../queries/budget";
import { getDashboardMetrics } from "../queries/dashboard";
import { listMenuItems } from "../queries/kitchen";
import { getLogisticsSummary } from "../queries/logistics";
import { listMemberCustomChecklistItems } from "../queries/onboarding";
import { listDuesTypePayors } from "../queries/payments";
import { listShelters } from "../queries/shelters";
import { listTasks } from "../queries/tasks";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

// playa-0i3qp.11.100: every annual reader returns `year = Y AND event_id IS NULL`, so an event's
// row that carries the same year never shows on the annual path, and an eventId read returns the
// event's rows only. Each table gets one annual row and one event row in the same year.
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

const YEAR = 2041;
const DAY = "2041-08-25";
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  annualMember: randomUUID(),
  eventMember: randomUUID(),
  shiftType: randomUUID(),
  category: randomUUID(),
  payment: randomUUID(),
};

describe.skipIf(!client)("annual readers exclude same-year event rows", () => {
  beforeAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Annual Rows Org', ${`annual-rows-${ids.org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.event}, ${ids.org}, 'main', 'Main Event', 'published', '2041-08-20', '2041-09-05', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, last_name, referral_code, role, status) VALUES
        (${ids.annualMember}, ${ids.org}, 'Annual', 'Member', ${ids.annualMember.slice(0, 12)}, 'member', 'active'),
        (${ids.eventMember}, ${ids.org}, 'Event', 'Member', ${ids.eventMember.slice(0, 12)}, 'member', 'active')`;
      // Event-owned member rows must name a participant of that event (*_participant_same_event_fkey).
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.event}, ${ids.annualMember}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.event}, ${ids.eventMember}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.tasks (org_id, event_id, year, title) VALUES
        (${ids.org}, NULL, ${YEAR}, 'Annual task'), (${ids.org}, ${ids.event}, ${YEAR}, 'Event task')`;
      await tx`INSERT INTO public.budget_items (org_id, event_id, year, description) VALUES
        (${ids.org}, NULL, ${YEAR}, 'Annual budget'), (${ids.org}, ${ids.event}, ${YEAR}, 'Event budget')`;
      await tx`INSERT INTO public.menu_items (org_id, event_id, year, date, meal_type, name) VALUES
        (${ids.org}, NULL, ${YEAR}, ${DAY}, 'dinner', 'Annual dinner'),
        (${ids.org}, ${ids.event}, ${YEAR}, ${DAY}, 'dinner', 'Event dinner')`;
      await tx`INSERT INTO public.shelters (org_id, event_id, year, shelter_type, name) VALUES
        (${ids.org}, NULL, ${YEAR}, 'tent', 'Annual tent'), (${ids.org}, ${ids.event}, ${YEAR}, 'tent', 'Event tent')`;
      await tx`INSERT INTO public.applications (org_id, event_id, year, user_id, status) VALUES
        (${ids.org}, NULL, ${YEAR}, ${ids.annualMember}, 'pending'),
        (${ids.org}, ${ids.event}, ${YEAR}, ${ids.eventMember}, 'pending')`;
      await tx`INSERT INTO public.shift_types (id, org_id, name) VALUES (${ids.shiftType}, ${ids.org}, 'Greeter')`;
      await tx`INSERT INTO public.shifts (org_id, event_id, year, shift_type_id, shift_date) VALUES
        (${ids.org}, NULL, ${YEAR}, ${ids.shiftType}, ${DAY}),
        (${ids.org}, ${ids.event}, ${YEAR}, ${ids.shiftType}, ${DAY})`;
      await tx`INSERT INTO public.sap_assignments (org_id, event_id, year, user_id) VALUES
        (${ids.org}, NULL, ${YEAR}, ${ids.annualMember}), (${ids.org}, ${ids.event}, ${YEAR}, ${ids.eventMember})`;
      await tx`INSERT INTO public.important_dates (org_id, event_id, year, title, date) VALUES
        (${ids.org}, NULL, ${YEAR}, 'Annual date', ${DAY}), (${ids.org}, ${ids.event}, ${YEAR}, 'Event date', ${DAY})`;
      await tx`INSERT INTO public.checklist_categories (id, org_id, name) VALUES (${ids.category}, ${ids.org}, 'Gear')`;
      await tx`INSERT INTO public.member_custom_checklist_items (org_id, event_id, year, user_id, category_id, name) VALUES
        (${ids.org}, NULL, ${YEAR}, ${ids.annualMember}, ${ids.category}, 'Annual item'),
        (${ids.org}, ${ids.event}, ${YEAR}, ${ids.annualMember}, ${ids.category}, 'Event item')`;
      await tx`INSERT INTO public.payments (id, org_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.payment}, ${ids.org}, 300, 'succeeded', '2041-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments (org_id, event_id, payment_id, user_id, paid_by_user_id, description, price, total, dues_type, year) VALUES
        (${ids.org}, NULL, ${ids.payment}, ${ids.annualMember}, ${ids.annualMember}, 'Annual dues', 100, 100, 'base_dues', ${YEAR}),
        (${ids.org}, ${ids.event}, ${ids.payment}, ${ids.eventMember}, ${ids.eventMember}, 'Event dues', 200, 200, 'base_dues', ${YEAR})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      for (const table of [
        "dues_payments",
        "payments",
        "member_custom_checklist_items",
        "checklist_categories",
        "important_dates",
        "sap_assignments",
        "shifts",
        "shift_types",
        "applications",
        "shelters",
        "menu_items",
        "budget_items",
        "tasks",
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

  it("listTasks: a year reads the annual task, an eventId the event's", async () => {
    expect((await listTasks(ids.org, { year: YEAR })).map((r) => r.title)).toEqual(["Annual task"]);
    expect((await listTasks(ids.org, { year: YEAR, eventId: ids.event })).map((r) => r.title)).toEqual(["Event task"]);
  });

  it("listBudgetItems: a year reads the annual line, an eventId the event's", async () => {
    expect((await listBudgetItems(ids.org, { year: YEAR })).map((r) => r.description)).toEqual(["Annual budget"]);
    expect((await listBudgetItems(ids.org, { eventId: ids.event })).map((r) => r.description)).toEqual([
      "Event budget",
    ]);
  });

  it("listMenuItems: a year reads the annual menu, an eventId the event's", async () => {
    expect((await listMenuItems(ids.org, { year: YEAR })).map((r) => r.name)).toEqual(["Annual dinner"]);
    expect((await listMenuItems(ids.org, { eventId: ids.event })).map((r) => r.name)).toEqual(["Event dinner"]);
  });

  it("listMemberCustomChecklistItems: a year reads the annual item, an eventId the event's", async () => {
    expect((await listMemberCustomChecklistItems(ids.org, { year: YEAR })).map((r) => r.name)).toEqual(["Annual item"]);
    expect((await listMemberCustomChecklistItems(ids.org, { eventId: ids.event })).map((r) => r.name)).toEqual([
      "Event item",
    ]);
  });

  it("listShelters: a year reads the annual shelter, an eventId the event's", async () => {
    expect((await listShelters(ids.org, { year: YEAR })).map((r) => r.name)).toEqual(["Annual tent"]);
    expect((await listShelters(ids.org, { eventId: ids.event })).map((r) => r.name)).toEqual(["Event tent"]);
  });

  it("getDashboardMetrics counts the annual application, shift, shelter and date only", async () => {
    const metrics = await getDashboardMetrics(ids.org, YEAR, "2041-01-01");

    expect(metrics).toMatchObject({ pendingApplications: 1, upcomingShifts: 1, availableShelters: 1, nextUpCount: 1 });
  });

  it("getLogisticsSummary counts the annual SAP assignment only", async () => {
    expect((await getLogisticsSummary(ids.org, YEAR)).sapAssigned).toBe(1);
  });

  it("listDuesTypePayors lists the annual payor only", async () => {
    const payors = await listDuesTypePayors(ids.org, { duesType: "base_dues", year: YEAR });

    expect(payors.map((p) => p.userId)).toEqual([ids.annualMember]);
  });
});
