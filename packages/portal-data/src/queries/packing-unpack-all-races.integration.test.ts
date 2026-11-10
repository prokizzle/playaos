// @vitest-environment node

/**
 * playa-0i3qp.11.64: "Unpack everything" racing the other packing writers, against an isolated local
 * Postgres.
 *
 *   1. A camp-item delete removes the item's placements before its statuses, the placement writers'
 *      order, so it never deadlocks a reset that holds a placement while it waits for that status.
 *   2. A placement written while a reset runs waits on the user's per-year packing lock, so the
 *      final state is one a serial order produces: a bag placement always has a `packed` status.
 */

import { lockPackingYear, placePackingItem, unpackAllForYear } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { deletePackingCampItem } from "./packing-camp";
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
const enabled = requested && localDatabase;

const YEAR = 2094;
const ids = { org: randomUUID(), member: randomUUID(), category: randomUUID(), container: randomUUID() };
const BASE = "shelter/unpack-race-rebar-caps";

async function rows<T>(query: ReturnType<typeof sql>) {
  return (await dbAdmin.execute(query)) as unknown as T[];
}

async function newCampItem() {
  const id = randomUUID();
  await dbAdmin.execute(sql`INSERT INTO public.packing_list_items (id, org_id, category_id, name)
    VALUES (${id}, ${ids.org}, ${ids.category}, 'Race item')`);
  return `camp:${id}`;
}

async function packInBag(slug: string) {
  await dbAdmin.execute(sql`
    INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
    VALUES (${ids.member}, ${slug}, ${YEAR}, 'packed')
    ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET status = 'packed'`);
  await dbAdmin.execute(sql`
    INSERT INTO public.packing_item_placements (supabase_user_id, slug, year, container_id)
    VALUES (${ids.member}, ${slug}, ${YEAR}, ${ids.container})
    ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET container_id = EXCLUDED.container_id`);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Every placement of the year with the status of its slug (null when no status row). */
async function placedStatuses() {
  return rows<{ slug: string; status: string | null }>(sql`
    SELECT p.slug, s.status FROM public.packing_item_placements p
    LEFT JOIN public.packing_item_status s
      ON s.supabase_user_id = p.supabase_user_id AND s.slug = p.slug AND s.year = p.year
    WHERE p.supabase_user_id = ${ids.member} AND p.year = ${YEAR}`);
}

describe.skipIf(!enabled)("unpack everything vs. concurrent packing writers (playa-0i3qp.11.64)", () => {
  beforeAll(async () => {
    await dbAdmin.execute(sql`INSERT INTO public.organizations (id, name, slug)
      VALUES (${ids.org}, 'Unpack races', ${`unpack-races-${ids.org}`})`);
    await dbAdmin.execute(
      sql`INSERT INTO auth.users (id, email) VALUES (${ids.member}, ${`${ids.member}@unpack-race.example.com`})`,
    );
    // An auth.users trigger may already have created the row.
    await dbAdmin.execute(sql`INSERT INTO public.global_accounts (id, email)
      VALUES (${ids.member}, ${`${ids.member}@unpack-race.example.com`}) ON CONFLICT (id) DO NOTHING`);
    await dbAdmin.execute(sql`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
      VALUES (${randomUUID()}, ${ids.org}, ${ids.member}, ${randomUUID().slice(0, 12)}, 'member', 'active')`);
    await dbAdmin.execute(sql`INSERT INTO public.packing_list_categories (id, org_id, name)
      VALUES (${ids.category}, ${ids.org}, 'Gear')`);
    await dbAdmin.execute(sql`INSERT INTO public.containers (id, supabase_user_id, name)
      VALUES (${ids.container}, ${ids.member}, 'Tote')`);
  });

  beforeEach(async () => {
    await dbAdmin.execute(sql`DELETE FROM public.packing_item_placements WHERE supabase_user_id = ${ids.member}`);
    await dbAdmin.execute(sql`DELETE FROM public.packing_item_status WHERE supabase_user_id = ${ids.member}`);
  });

  afterAll(async () => {
    if (!enabled) return;
    await dbAdmin.execute(sql`DELETE FROM public.packing_item_placements WHERE supabase_user_id = ${ids.member}`);
    await dbAdmin.execute(sql`DELETE FROM public.packing_item_status WHERE supabase_user_id = ${ids.member}`);
    await dbAdmin.execute(sql`DELETE FROM public.containers WHERE supabase_user_id = ${ids.member}`);
    await dbAdmin.execute(sql`DELETE FROM public.packing_list_items WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM public.packing_list_categories WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM public.profiles WHERE org_id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM public.organizations WHERE id = ${ids.org}`);
    await dbAdmin.execute(sql`DELETE FROM public.global_accounts WHERE id = ${ids.member}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${ids.member}`);
  });

  it("deletes a camp item while the year is unpacked without a deadlock", async () => {
    for (let round = 0; round < 8; round++) {
      const slug = await newCampItem();
      await packInBag(BASE);
      await packInBag(slug);

      const results = await Promise.allSettled([
        unpackAllForYear(ids.member, YEAR),
        deletePackingCampItem(ids.org, slug.slice("camp:".length)),
        unpackAllForYear(ids.member, YEAR),
      ]);

      const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(failures.map((f) => String(f.reason))).toEqual([]);
      // The deleted item leaves no tracking rows; the base item ends unpacked.
      const left = await rows<{ slug: string }>(sql`SELECT slug FROM public.packing_item_status
        WHERE supabase_user_id = ${ids.member} AND slug = ${slug}`);
      expect(left).toEqual([]);
      expect(await placedStatuses()).toEqual([]);
    }
  });

  it("makes a placement written during a reset wait, so a bag never holds an unpacked item", async () => {
    await packInBag(BASE);
    const slug = await newCampItem();

    // Hold the user's year lock as a reset in progress would.
    const held = deferred();
    const lockTaken = deferred();
    const holder = dbAdmin.transaction(async (tx) => {
      await lockPackingYear(tx, ids.member, YEAR);
      lockTaken.resolve();
      await held.promise;
    });
    await lockTaken.promise;

    let placed = false;
    const place = placePackingItem(ids.member, { slug, containerId: ids.container, year: YEAR }).then((ok) => {
      placed = true;
      return ok;
    });
    const reset = unpackAllForYear(ids.member, YEAR);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(placed).toBe(false);

    held.resolve();
    await holder;
    await expect(place).resolves.toBe(true);
    await reset;

    // Whichever ran second, every placement still in a bag is `packed`.
    for (const row of await placedStatuses()) expect(row).toEqual({ slug: row.slug, status: "packed" });
  });

  it("resets only the packed rows it locked, never one packed while it waited", async () => {
    // Status writers take no year lock, so a row can become `packed` while the reset waits for a
    // lock. A separate UPDATE would re-scan, lock that row out of slug order and reset it; that
    // out-of-order lock is what deadlocks with deleteContainer. The reset must leave it packed.
    const early = "shelter/unpack-race-a-early";
    const late = "shelter/unpack-race-b-late";
    const setStatus = (slug: string, status: string) =>
      dbAdmin.execute(sql`
        INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status)
        VALUES (${ids.member}, ${slug}, ${YEAR}, ${status})
        ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET status = EXCLUDED.status`);
    await setStatus(early, "have");
    await setStatus(late, "packed");

    // Hold the later row's lock so the reset waits inside its ordered scan.
    const held = deferred();
    const lockTaken = deferred();
    const holder = dbAdmin.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM public.packing_item_status
        WHERE supabase_user_id = ${ids.member} AND slug = ${late} AND year = ${YEAR} FOR UPDATE`);
      lockTaken.resolve();
      await held.promise;
    });
    await lockTaken.promise;

    let finished = false;
    const reset = unpackAllForYear(ids.member, YEAR).then((result) => {
      finished = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(finished).toBe(false);

    // The earlier row is packed and committed while the reset waits.
    await setStatus(early, "packed");
    held.resolve();
    await holder;

    await expect(reset).resolves.toEqual({ unpacked: 1, unplaced: 0 });
    const statuses = await rows<{ slug: string; status: string }>(sql`SELECT slug, status
      FROM public.packing_item_status WHERE supabase_user_id = ${ids.member} AND year = ${YEAR}
      ORDER BY slug`);
    expect(statuses).toEqual([
      { slug: early, status: "packed" },
      { slug: late, status: "have" },
    ]);
  });

  it("keeps every bag placement packed across racing places and resets", async () => {
    for (let round = 0; round < 5; round++) {
      await packInBag(BASE);
      const fresh = [await newCampItem(), await newCampItem()];
      const results = await Promise.allSettled([
        unpackAllForYear(ids.member, YEAR),
        ...fresh.map((slug) => placePackingItem(ids.member, { slug, containerId: ids.container, year: YEAR })),
        unpackAllForYear(ids.member, YEAR),
      ]);
      expect(results.filter((r) => r.status === "rejected")).toEqual([]);
      for (const row of await placedStatuses()) expect(row).toEqual({ slug: row.slug, status: "packed" });
    }
  });
});
