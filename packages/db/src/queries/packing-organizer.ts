import { and, desc, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { containers, personalItems } from "../schema/packing";
import { packingItemStatus } from "../schema/packing-template";
import { currentBmYear } from "./bm";

/**
 * Personal item status moved to `packing_item_status` (2026-08-08 composition spec) so a
 * single store covers base, camp, and personal items — see the migration in
 * `supabase/migrations/20260808201949_packing_template_composition.sql`. This
 * dashboard-organizer path isn't migrated to `getResolvedPackingList` yet (that's UI work
 * deferred to a follow-up), so it reads/writes the status store directly by the item's
 * synthetic "me:<uuid>" slug, scoped to the current calendar year.
 */
function personalItemSlug(id: string): string {
  return `me:${id}`;
}

// ─── Items ──────────────────────────────────────────────────────────────

export interface PersonalItem {
  id: string;
  catalogItemId: string | null;
  name: string;
  category: string;
  tags: string[];
  qty: number;
  unit: string | null;
  status: string;
  containerId: string | null;
  notes: string | null;
}

export async function listPersonalItems(
  supabaseUserId: string,
  opts?: { status?: string; containerId?: string },
): Promise<PersonalItem[]> {
  const conditions = [eq(personalItems.supabaseUserId, supabaseUserId)];
  if (opts?.containerId !== undefined) conditions.push(eq(personalItems.containerId, opts.containerId));

  const rows = await dbAdmin
    .select({
      id: personalItems.id,
      catalogItemId: personalItems.catalogItemId,
      name: personalItems.name,
      category: personalItems.category,
      tags: personalItems.tags,
      qty: personalItems.qty,
      unit: personalItems.unit,
      containerId: personalItems.containerId,
      notes: personalItems.notes,
      overridesSlug: personalItems.overridesSlug,
    })
    .from(personalItems)
    .where(and(...conditions))
    .orderBy(desc(personalItems.createdAt));

  const year = currentBmYear();
  const statusRows = await dbAdmin
    .select({ slug: packingItemStatus.slug, status: packingItemStatus.status })
    .from(packingItemStatus)
    .where(and(eq(packingItemStatus.supabaseUserId, supabaseUserId), eq(packingItemStatus.year, year)));
  const statusBySlug = new Map(statusRows.map((row) => [row.slug, row.status]));

  const items = rows.map(({ overridesSlug, ...row }) => ({
    ...row,
    status: statusBySlug.get(overridesSlug ?? personalItemSlug(row.id)) ?? "need",
  }));
  return opts?.status ? items.filter((item) => item.status === opts.status) : items;
}

export async function createPersonalItem(
  supabaseUserId: string,
  input: { name: string; category: string; qty?: number; unit?: string | null; notes?: string | null },
): Promise<{ id: string }> {
  const [row] = await dbAdmin
    .insert(personalItems)
    .values({
      supabaseUserId,
      name: input.name,
      category: input.category,
      qty: input.qty ?? 1,
      unit: input.unit ?? null,
      notes: input.notes ?? null,
    })
    .returning({ id: personalItems.id });
  if (!row) throw new Error("createPersonalItem: insert returned no row");
  return row;
}

export async function togglePersonalItemStatus(supabaseUserId: string, id: string): Promise<void> {
  // The old `UPDATE ... WHERE id = ? AND supabase_user_id = ?` verified ownership as a side
  // effect of its WHERE clause — a foreign or bogus id silently matched zero rows. An
  // upsert into packing_item_status has no such built-in check (it's keyed by the caller's
  // own supabaseUserId, so a forged id would still write, just under a slug nobody reads),
  // so ownership is verified explicitly here, the same way assignItemToContainer below
  // verifies container ownership. No-op rather than throw, to preserve the old UPDATE's
  // exact silent-no-op-on-no-match behavior.
  const [item] = await dbAdmin
    .select({ id: personalItems.id, overridesSlug: personalItems.overridesSlug })
    .from(personalItems)
    .where(and(eq(personalItems.id, id), eq(personalItems.supabaseUserId, supabaseUserId)))
    .limit(1);
  if (!item) return;

  // The resolver (packing-composition.ts) keys status by overridesSlug when a personal item
  // patches a base item rather than adding a new one — match that here or the toggle writes
  // under a slug nobody reads.
  const slug = item.overridesSlug ?? personalItemSlug(id);
  const year = currentBmYear();
  await dbAdmin
    .insert(packingItemStatus)
    .values({ supabaseUserId, slug, year, status: "have" })
    .onConflictDoUpdate({
      target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
      set: {
        status: sql`CASE WHEN ${packingItemStatus.status} = 'need' THEN 'have' ELSE 'need' END`,
        updatedAt: sql`now()`,
      },
    });
}

export async function assignItemToContainer(
  supabaseUserId: string,
  itemId: string,
  containerId: string | null,
): Promise<void> {
  if (containerId !== null) {
    // Verify container belongs to the same user — prevents cross-user assignment.
    const [container] = await dbAdmin
      .select({ id: containers.id })
      .from(containers)
      .where(and(eq(containers.id, containerId), eq(containers.supabaseUserId, supabaseUserId)))
      .limit(1);
    if (!container) throw new Error("Container not found or not owned by user");
  }

  await dbAdmin
    .update(personalItems)
    .set({ containerId })
    .where(and(eq(personalItems.id, itemId), eq(personalItems.supabaseUserId, supabaseUserId)));
}

export async function deletePersonalItem(supabaseUserId: string, id: string): Promise<void> {
  await dbAdmin
    .delete(personalItems)
    .where(and(eq(personalItems.id, id), eq(personalItems.supabaseUserId, supabaseUserId)));
}

// ─── Containers ─────────────────────────────────────────────────────────

export interface ContainerRow {
  id: string;
  name: string;
  type: string;
  size: string | null;
  notes: string | null;
}

export async function listContainers(supabaseUserId: string): Promise<ContainerRow[]> {
  return dbAdmin
    .select({
      id: containers.id,
      name: containers.name,
      type: containers.type,
      size: containers.size,
      notes: containers.notes,
    })
    .from(containers)
    .where(eq(containers.supabaseUserId, supabaseUserId))
    .orderBy(containers.name);
}

export async function createContainer(
  supabaseUserId: string,
  input: { name: string; type?: string; size?: string | null },
): Promise<{ id: string }> {
  const [row] = await dbAdmin
    .insert(containers)
    .values({ supabaseUserId, name: input.name, type: input.type ?? "other", size: input.size ?? null })
    .returning({ id: containers.id });
  if (!row) throw new Error("createContainer: insert returned no row");
  return row;
}

export async function deleteContainer(supabaseUserId: string, id: string): Promise<void> {
  await dbAdmin.delete(containers).where(and(eq(containers.id, id), eq(containers.supabaseUserId, supabaseUserId)));
}
