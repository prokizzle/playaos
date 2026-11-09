// @vitest-environment node

/**
 * playa-0i3qp.11.2.40: kitchen and shopping writes on archived events, against an isolated local
 * Postgres (ADR-132: archived events are read-only).
 *
 * Each writer takes its row, then holds the event FOR SHARE until commit. Archiving takes the event
 * FOR UPDATE, so the two serialize on that row: a write that starts while an archive is in flight
 * waits for it and is then refused. The inventory page's conversion of a purchased item is
 * reconciliation and stays allowed on an archived event.
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { setMemberEventAttendance } from "../members/event-readiness";
import * as shopping from "../shopping/writers";
import * as kitchen from "./writers";
import { randomUUID } from "node:crypto";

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2039;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  attendee: randomUUID(),
  outsider: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  archived: randomUUID(),
  archivedMenu: randomUUID(),
  archivedIngredient: randomUUID(),
  archivedShopping: randomUUID(),
  archivedPurchased: randomUUID(),
  eventMenu: randomUUID(),
  otherEventMenu: randomUUID(),
  eventShopping: randomUUID(),
};

const LIVE = { year: YEAR, eventId: ids.event };
const ARCHIVED = { year: YEAR - 1, eventId: ids.archived };
const ANNUAL = { year: YEAR, eventId: null };

const READ_ONLY = { code: "EVENT_READ_ONLY" };

const PATCH: kitchen.MenuItemPatch = {
  name: "Chili",
  description: null,
  stationAssignment: null,
  leadAssignment: null,
  prepNotes: null,
  isVegan: false,
  isVegetarian: false,
  isGlutenFree: false,
};

const SHOPPING_PATCH: shopping.ShoppingItemPatch = {
  title: "Rope",
  quantity: 1,
  unitCost: null,
  store: null,
  notes: null,
  assigneeId: null,
  team: null,
  dueDate: null,
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function count(table: string, where: postgres.PendingQuery<postgres.Row[]>) {
  const [row] = await sql()<{ count: number }[]>`SELECT count(*)::int AS count FROM ${sql()(table)} WHERE ${where}`;
  return row?.count ?? 0;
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
  throw new Error("No backend blocked on the archive");
}

/** Start `write` while an archive of the live event holds its row, then commit the archive. */
async function duringArchive(write: () => Promise<unknown>) {
  let pending: Promise<unknown> | undefined;
  await sql().begin(async (tx) => {
    const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
    await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    pending = write();
    // Keep the rejection from surfacing as unhandled before it is awaited below.
    pending.catch(() => undefined);
    await waitForBlockedBy(pid);
  });
  return pending;
}

describe.skipIf(!client)("kitchen and shopping writes on archived events (playa-0i3qp.11.2.40)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Kitchen archive', ${`kitchen-archive-${ids.org}`})`;
      for (const id of [ids.admin, ids.attendee, ids.outsider]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 12)}, 'admin', 'active')`;
      }
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published', ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.otherEvent}, ${ids.org}, ${`other-${ids.otherEvent}`}, 'Other', 'published', ${`${YEAR}-05-01`}, ${`${YEAR}-05-04`}, 'UTC', now()),
        (${ids.archived}, ${ids.org}, ${`old-${ids.archived}`}, 'Old burn', 'archived', ${`${YEAR - 1}-08-25`}, ${`${YEAR - 1}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
        VALUES (${ids.org}, ${ids.event}, ${ids.attendee}, 'confirmed', 'attending')`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.shopping_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.inventory_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.inventory_locations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_ingredients WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.kitchen_daily_notes WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.events SET status = 'published' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      await tx`UPDATE public.event_participations SET attendance_response = 'attending'
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee}`;
      await tx`INSERT INTO public.menu_items (id, org_id, event_id, year, date, meal_type, name) VALUES
        (${ids.archivedMenu}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, ${`${YEAR - 1}-08-26`}, 'dinner', 'Old chili'),
        (${ids.eventMenu}, ${ids.org}, ${ids.event}, ${YEAR}, ${`${YEAR}-08-26`}, 'dinner', 'Chili'),
        (${ids.otherEventMenu}, ${ids.org}, ${ids.otherEvent}, ${YEAR}, ${`${YEAR}-05-02`}, 'dinner', 'Soup')`;
      await tx`INSERT INTO public.menu_ingredients (id, org_id, event_id, menu_item_id, ingredient)
        VALUES (${ids.archivedIngredient}, ${ids.org}, ${ids.archived}, ${ids.archivedMenu}, 'Beans')`;
      await tx`INSERT INTO public.shopping_items (id, org_id, event_id, year, title, status) VALUES
        (${ids.archivedShopping}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, 'Old rope', 'open'),
        (${ids.archivedPurchased}, ${ids.org}, ${ids.archived}, ${YEAR - 1}, 'Old rebar', 'completed'),
        (${ids.eventShopping}, ${ids.org}, ${ids.event}, ${YEAR}, 'Rope', 'open')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shopping_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.inventory_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.inventory_locations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_ingredients WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.menu_items WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.kitchen_daily_notes WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "createMenuItem",
      () =>
        kitchen.createMenuItem(ids.org, ARCHIVED, ids.admin, {
          ...PATCH,
          date: `${YEAR - 1}-08-27`,
          mealType: "lunch",
        }),
    ],
    ["updateMenuItem", () => kitchen.updateMenuItem(ids.org, ARCHIVED, ids.archivedMenu, { ...PATCH, name: "Edited" })],
    ["deactivateMenuItem", () => kitchen.deactivateMenuItem(ids.org, ARCHIVED, ids.archivedMenu)],
    [
      "addIngredient",
      () =>
        kitchen.addIngredient(ids.org, ARCHIVED, ids.archivedMenu, {
          ingredient: "Salt",
          quantityPerPerson: null,
          unit: null,
          notes: null,
        }),
    ],
    ["removeIngredient", () => kitchen.removeIngredient(ids.org, ARCHIVED, ids.archivedIngredient)],
    [
      "saveDailyNotes",
      () =>
        kitchen.saveDailyNotes(ids.org, ARCHIVED, ids.admin, `${YEAR - 1}-08-26`, {
          notes: "late",
          headcountEstimate: null,
          veganCount: null,
          vegetarianCount: null,
          glutenFreeCount: null,
        }),
    ],
    ["addShoppingItem", () => shopping.addShoppingItem(ids.org, ARCHIVED, "New rope")],
    ["updateShoppingItem", () => shopping.updateShoppingItem(ids.org, ARCHIVED, ids.archivedShopping, SHOPPING_PATCH)],
    ["toggleShoppingItem", () => shopping.toggleShoppingItem(ids.org, ARCHIVED, ids.archivedShopping, true)],
    ["deleteShoppingItem", () => shopping.deleteShoppingItem(ids.org, ARCHIVED, ids.archivedShopping)],
    [
      "convertShoppingItemInScope",
      () => shopping.convertShoppingItemInScope(ids.org, ARCHIVED, ids.archivedPurchased, null),
    ],
  ])("%s refuses an archived event and changes nothing", async (_name, write) => {
    await expect(write()).rejects.toMatchObject(READ_ONLY);

    const archived = sql()`org_id = ${ids.org} AND event_id = ${ids.archived}`;
    expect(await count("menu_items", archived)).toBe(1);
    expect(await count("menu_items", sql()`id = ${ids.archivedMenu} AND name = 'Old chili' AND is_active`)).toBe(1);
    expect(await count("menu_ingredients", archived)).toBe(1);
    expect(await count("kitchen_daily_notes", archived)).toBe(0);
    expect(await count("shopping_items", archived)).toBe(2);
    expect(
      await count("shopping_items", sql()`id = ${ids.archivedShopping} AND status = 'open' AND title = 'Old rope'`),
    ).toBe(1);
    expect(await count("inventory_items", sql()`org_id = ${ids.org}`)).toBe(0);
  });

  it("makes a menu create started during an archive wait, then refuses it", async () => {
    const create = duringArchive(() =>
      kitchen.createMenuItem(ids.org, LIVE, ids.admin, { ...PATCH, date: `${YEAR}-08-27`, mealType: "lunch" }),
    );
    await expect(create).rejects.toMatchObject(READ_ONLY);
    expect(await count("menu_items", sql()`org_id = ${ids.org} AND event_id = ${ids.event}`)).toBe(1);
  });

  it("makes a shopping toggle started during an archive wait, then refuses it", async () => {
    const toggle = duringArchive(() => shopping.toggleShoppingItem(ids.org, LIVE, ids.eventShopping, true));
    await expect(toggle).rejects.toMatchObject(READ_ONLY);
    expect(await count("shopping_items", sql()`id = ${ids.eventShopping} AND status = 'open'`)).toBe(1);
  });

  it("never reaches another event's row, nor an event row from the annual path", async () => {
    await expect(kitchen.updateMenuItem(ids.org, LIVE, ids.otherEventMenu, PATCH)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(kitchen.deactivateMenuItem(ids.org, ANNUAL, ids.eventMenu)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(await count("menu_items", sql()`org_id = ${ids.org} AND is_active AND name IN ('Chili', 'Soup')`)).toBe(2);
  });

  it("keeps an event's daily note apart from the annual note for the same date", async () => {
    const values = {
      notes: "event",
      headcountEstimate: 40,
      veganCount: null,
      vegetarianCount: null,
      glutenFreeCount: null,
    };
    await kitchen.saveDailyNotes(ids.org, LIVE, ids.admin, `${YEAR}-08-26`, values);
    await kitchen.saveDailyNotes(ids.org, ANNUAL, ids.admin, `${YEAR}-08-26`, { ...values, notes: "annual" });
    await kitchen.saveDailyNotes(ids.org, LIVE, ids.admin.toUpperCase(), `${YEAR}-08-26`, {
      ...values,
      notes: "edited",
    });

    const rows = await sql()<{ event_id: string | null; notes: string }[]>`
      SELECT event_id, notes FROM public.kitchen_daily_notes WHERE org_id = ${ids.org} ORDER BY notes`;
    expect(rows).toEqual([
      { event_id: null, notes: "annual" },
      { event_id: ids.event, notes: "edited" },
    ]);
  });

  it("copies the parent menu item's event onto a new ingredient", async () => {
    await kitchen.addIngredient(ids.org, LIVE, ids.eventMenu.toUpperCase(), {
      ingredient: "Onion",
      quantityPerPerson: "0.1",
      unit: "lb",
      notes: null,
    });
    expect(await count("menu_ingredients", sql()`menu_item_id = ${ids.eventMenu} AND event_id = ${ids.event}`)).toBe(1);
  });

  it("assigns an event's attendee, given uppercase, and refuses someone outside the event", async () => {
    await shopping.updateShoppingItem(ids.org, LIVE, ids.eventShopping.toUpperCase(), {
      ...SHOPPING_PATCH,
      assigneeId: ids.attendee.toUpperCase(),
    });
    expect(await count("shopping_items", sql()`id = ${ids.eventShopping} AND assignee_id = ${ids.attendee}`)).toBe(1);

    await expect(
      shopping.updateShoppingItem(ids.org, LIVE, ids.eventShopping, { ...SHOPPING_PATCH, assigneeId: ids.outsider }),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count("shopping_items", sql()`id = ${ids.eventShopping} AND assignee_id = ${ids.attendee}`)).toBe(1);
  });

  // setMemberEventAttendance holds the participation FOR NO KEY UPDATE while it writes the answer. The
  // assignment's participation lock must conflict with that, or the check passes on the old answer.
  it("makes an assignment wait for a not_attending answer in flight, then refuses it", async () => {
    let pending: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee} FOR NO KEY UPDATE`;
      await tx`UPDATE public.event_participations SET attendance_response = 'not_attending'
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee}`;
      pending = shopping.updateShoppingItem(ids.org, LIVE, ids.eventShopping, {
        ...SHOPPING_PATCH,
        assigneeId: ids.attendee,
      });
      pending.catch(() => undefined);
      await waitForBlockedBy(pid);
    });
    await expect(pending).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await count("shopping_items", sql()`id = ${ids.eventShopping} AND assignee_id IS NULL`)).toBe(1);
  });

  it("never deadlocks an assignment against the member's attendance answer", async () => {
    for (let round = 0; round < 10; round += 1) {
      const response = round % 2 === 0 ? "not_attending" : "attending";
      const [assigned, answered] = await Promise.allSettled([
        shopping.updateShoppingItem(ids.org, LIVE, ids.eventShopping, { ...SHOPPING_PATCH, assigneeId: ids.attendee }),
        setMemberEventAttendance({
          orgId: ids.org,
          eventId: ids.event,
          profileId: ids.attendee,
          attendanceResponse: response,
        }),
      ]);
      expect(answered.status).toBe("fulfilled");
      // Either order is valid; only an eligibility refusal may fail the assignment, never 40P01.
      if (assigned.status === "rejected") expect(assigned.reason).toMatchObject({ code: "VALIDATION" });
      await sql()`UPDATE public.shopping_items SET assignee_id = NULL WHERE id = ${ids.eventShopping}`;
      await sql()`UPDATE public.event_participations SET attendance_response = 'attending'
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.attendee}`;
    }
  });

  it("still converts a purchased item of an archived event from the inventory page", async () => {
    await shopping.convertPurchasedShoppingItem(ids.org, ids.archivedPurchased, null);

    const [linked] = await sql()<{ name: string }[]>`
      SELECT i.name FROM public.shopping_items s
      JOIN public.inventory_items i ON i.id = s.inventory_item_id AND i.org_id = s.org_id
      WHERE s.id = ${ids.archivedPurchased}`;
    expect(linked?.name).toBe("Old rebar");
    // A second conversion finds no unlinked row.
    await expect(shopping.convertPurchasedShoppingItem(ids.org, ids.archivedPurchased, null)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
