import { and, desc, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { containers, personalItems } from "../schema/packing";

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
  if (opts?.status) conditions.push(eq(personalItems.status, opts.status));
  if (opts?.containerId !== undefined) conditions.push(eq(personalItems.containerId, opts.containerId));

  return dbAdmin
    .select({
      id: personalItems.id,
      catalogItemId: personalItems.catalogItemId,
      name: personalItems.name,
      category: personalItems.category,
      tags: personalItems.tags,
      qty: personalItems.qty,
      unit: personalItems.unit,
      status: personalItems.status,
      containerId: personalItems.containerId,
      notes: personalItems.notes,
    })
    .from(personalItems)
    .where(and(...conditions))
    .orderBy(desc(personalItems.createdAt));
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
  await dbAdmin
    .update(personalItems)
    .set({
      status: sql`CASE WHEN ${personalItems.status} = 'need' THEN 'have' ELSE 'need' END`,
    })
    .where(and(eq(personalItems.id, id), eq(personalItems.supabaseUserId, supabaseUserId)));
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
