/**
 * Personal packing stays per year (playa-0i3qp.11.64, ADR-071 amendment). Two consequences checked
 * against real SQL:
 *
 *   1. countPackingStatusBySlug counts only one org's list. A member of two camps holds status rows
 *      for both camps' items in the same table, plus personal `me:` adds; camp A's admin usage counts
 *      must see base slugs and camp A's `camp:` slugs only.
 *   2. unpackAllForYear resets one user's one year: packed -> have and every placement deleted, while
 *      need/nope/camp_has, member notes, other years and other users are untouched.
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/packing-per-year.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { countPackingStatusBySlug, setPackingItemStatus } from "../queries/packing-composition";
import { placePackingItem, unpackAllForYear } from "../queries/packing-placement";
import { randomUUID } from "node:crypto";

const hasDb = !!process.env.DATABASE_URL_RLS;
const YEAR = 2091;
const OTHER_YEAR = 2092;

describe.skipIf(!hasDb)("personal packing per year (integration)", () => {
  const orgA = randomUUID();
  const orgB = randomUUID();
  const member = randomUUID();
  const other = randomUUID();
  const campItemA = randomUUID();
  const campItemB = randomUUID();
  const containerId = randomUUID();
  const base = "shelter/per-year-rebar-caps";
  const slugA = `camp:${campItemA}`;
  const slugB = `camp:${campItemB}`;
  const personal = `me:${randomUUID()}`;

  async function status(user: string, slug: string, year: number) {
    const rows = await dbAdmin.execute<{ status: string; member_notes: string | null }>(sql`
      SELECT status, member_notes FROM public.packing_item_status
      WHERE supabase_user_id = ${user} AND slug = ${slug} AND year = ${year}`);
    return rows[0];
  }

  async function placements(user: string, year: number) {
    const rows = await dbAdmin.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM public.packing_item_placements
      WHERE supabase_user_id = ${user} AND year = ${year}`);
    return rows[0]?.n ?? 0;
  }

  async function setStatus(user: string, slug: string, year: number, value: string, notes: string | null = null) {
    await dbAdmin.execute(sql`
      INSERT INTO public.packing_item_status (supabase_user_id, slug, year, status, member_notes)
      VALUES (${user}, ${slug}, ${year}, ${value}, ${notes})
      ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET status = EXCLUDED.status, member_notes = EXCLUDED.member_notes`);
  }

  async function place(user: string, slug: string, year: number, container: string) {
    await dbAdmin.execute(sql`
      INSERT INTO public.packing_item_placements (supabase_user_id, slug, year, container_id)
      VALUES (${user}, ${slug}, ${year}, ${container})
      ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET container_id = EXCLUDED.container_id`);
  }

  beforeAll(async () => {
    for (const [org, label] of [
      [orgA, "a"],
      [orgB, "b"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO public.organizations (id, name, slug) VALUES (${org}, ${`Per Year ${label}`}, ${`per-year-${label}-${org}`})`);
    }
    for (const user of [member, other]) {
      await dbAdmin.execute(
        sql`INSERT INTO auth.users (id, email) VALUES (${user}, ${`${user}@per-year.example.com`})`,
      );
      await dbAdmin.execute(
        // An auth.users trigger may already have created the row.
        sql`INSERT INTO public.global_accounts (id, email) VALUES (${user}, ${`${user}@per-year.example.com`}) ON CONFLICT (id) DO NOTHING`,
      );
    }
    // The member belongs to both camps; `other` only to camp A.
    for (const [user, org] of [
      [member, orgA],
      [member, orgB],
      [other, orgA],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${randomUUID()}, ${org}, ${user}, ${randomUUID().slice(0, 12)}, 'member', 'active')`);
    }
    for (const [org, item] of [
      [orgA, campItemA],
      [orgB, campItemB],
    ] as const) {
      const category = randomUUID();
      await dbAdmin.execute(
        sql`INSERT INTO public.packing_list_categories (id, org_id, name) VALUES (${category}, ${org}, 'Gear')`,
      );
      await dbAdmin.execute(sql`
        INSERT INTO public.packing_list_items (id, org_id, category_id, name) VALUES (${item}, ${org}, ${category}, 'Item')`);
    }
    for (const user of [member, other]) {
      await dbAdmin.execute(sql`
        INSERT INTO public.containers (id, supabase_user_id, name)
        VALUES (${user === member ? containerId : randomUUID()}, ${user}, 'Tote')`);
    }
  });

  afterAll(async () => {
    for (const user of [member, other]) {
      await dbAdmin.execute(sql`DELETE FROM public.packing_item_placements WHERE supabase_user_id = ${user}`);
      await dbAdmin.execute(sql`DELETE FROM public.packing_item_status WHERE supabase_user_id = ${user}`);
      await dbAdmin.execute(sql`DELETE FROM public.containers WHERE supabase_user_id = ${user}`);
    }
    for (const org of [orgA, orgB]) {
      await dbAdmin.execute(sql`DELETE FROM public.packing_list_items WHERE org_id = ${org}`);
      await dbAdmin.execute(sql`DELETE FROM public.packing_list_categories WHERE org_id = ${org}`);
      await dbAdmin.execute(sql`DELETE FROM public.profiles WHERE org_id = ${org}`);
      await dbAdmin.execute(sql`DELETE FROM public.organizations WHERE id = ${org}`);
    }
    for (const user of [member, other]) {
      await dbAdmin.execute(sql`DELETE FROM public.global_accounts WHERE id = ${user}`);
      await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${user}`);
    }
  });

  it("counts base and own-camp slugs only, for a member holding statuses in two orgs", async () => {
    for (const slug of [base, slugA, slugB, personal]) await setStatus(member, slug, YEAR, "need");
    await setStatus(other, base, YEAR, "have");
    await setStatus(other, slugA, YEAR, "have");
    // Another year never counts.
    await setStatus(member, slugA, OTHER_YEAR, "need");

    const countsA = await countPackingStatusBySlug(orgA, YEAR);
    expect(Object.fromEntries(countsA)).toEqual({ [base]: 2, [slugA]: 2 });

    const countsB = await countPackingStatusBySlug(orgB, YEAR);
    expect(Object.fromEntries(countsB)).toEqual({ [base]: 1, [slugB]: 1 });
  });

  it("unpacks one user's one year and leaves every other row as it was", async () => {
    await setStatus(member, base, YEAR, "packed", "in the blue tote");
    await setStatus(member, slugA, YEAR, "packed");
    await setStatus(member, slugB, YEAR, "need", "borrow one");
    await setStatus(member, personal, YEAR, "camp_has");
    await setStatus(member, "kitchen/per-year-spork", YEAR, "nope");
    await place(member, base, YEAR, containerId);
    await place(member, slugA, YEAR, containerId);
    // Another year of the same member, and the same year of another member.
    await setStatus(member, slugA, OTHER_YEAR, "packed");
    await place(member, slugA, OTHER_YEAR, containerId);
    await setStatus(other, base, YEAR, "packed");

    expect(await unpackAllForYear(member, YEAR)).toEqual({ unpacked: 2, unplaced: 2 });

    expect(await status(member, base, YEAR)).toEqual({ status: "have", member_notes: "in the blue tote" });
    expect(await status(member, slugA, YEAR)).toMatchObject({ status: "have" });
    expect(await status(member, slugB, YEAR)).toEqual({ status: "need", member_notes: "borrow one" });
    expect(await status(member, personal, YEAR)).toMatchObject({ status: "camp_has" });
    expect(await status(member, "kitchen/per-year-spork", YEAR)).toMatchObject({ status: "nope" });
    expect(await placements(member, YEAR)).toBe(0);

    expect(await status(member, slugA, OTHER_YEAR)).toMatchObject({ status: "packed" });
    expect(await placements(member, OTHER_YEAR)).toBe(1);
    expect(await status(other, base, YEAR)).toMatchObject({ status: "packed" });
  });

  it("runs alongside placement and status writes without a deadlock", async () => {
    // unpackAllForYear locks placements then statuses (steps 3-4 of the file's lock order) and no
    // container or camp-item lock. Racing it against writers that take steps 1-4 and 2+4 must
    // never raise 40P01.
    for (let round = 0; round < 5; round++) {
      await setStatus(member, base, YEAR, "packed");
      await setStatus(member, slugA, YEAR, "packed");
      await place(member, base, YEAR, containerId);
      const results = await Promise.allSettled([
        unpackAllForYear(member, YEAR),
        placePackingItem(member, { slug: slugA, containerId, year: YEAR }),
        placePackingItem(member, { slug: base, containerId, year: YEAR }),
        setPackingItemStatus(member, slugA, YEAR, "need"),
        setPackingItemStatus(member, base, YEAR, "have"),
        unpackAllForYear(member, YEAR),
      ]);
      const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(failures.map((f) => String(f.reason))).toEqual([]);
    }
  });

  it("is a no-op for a year with nothing packed", async () => {
    expect(await unpackAllForYear(member, 2093)).toEqual({ unpacked: 0, unplaced: 0 });
  });
});
