import { and, count, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { containers } from "../schema/packing";
import { packingItemPlacements, packingItemStatus } from "../schema/packing-template";
import { currentBmYear } from "./bm";
import type { ResolvedItem } from "./packing-resolver";

export const CONTAINER_TYPES = ["hdx_tote", "suitcase", "box", "bag", "other"] as const;
export type ContainerType = (typeof CONTAINER_TYPES)[number];

export interface ContainerRow {
  id: string;
  name: string;
  type: string;
  size: string | null;
  notes: string | null;
}

export interface ContainerWithCount extends ContainerRow {
  itemCount: number;
}

export interface ResolvedItemWithPlacement extends ResolvedItem {
  containerId: string | null;
  containerName: string | null;
}

async function assertOwnedContainer(tx: Tx, supabaseUserId: string, containerId: string): Promise<void> {
  const [container] = await tx
    .select({ id: containers.id })
    .from(containers)
    .where(and(eq(containers.id, containerId), eq(containers.supabaseUserId, supabaseUserId)))
    .limit(1);
  if (!container) throw new Error("Container not found or not owned by user");
}

async function upsertStatusPacked(tx: Tx, supabaseUserId: string, slug: string, year: number): Promise<void> {
  await tx
    .insert(packingItemStatus)
    .values({ supabaseUserId, slug, year, status: "packed" })
    .onConflictDoUpdate({
      target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
      set: { status: "packed", updatedAt: sql`now()` },
    });
}

async function upsertStatusHave(tx: Tx, supabaseUserId: string, slug: string, year: number): Promise<void> {
  await tx
    .insert(packingItemStatus)
    .values({ supabaseUserId, slug, year, status: "have" })
    .onConflictDoUpdate({
      target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
      set: { status: "have", updatedAt: sql`now()` },
    });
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

export async function listContainersWithCounts(
  supabaseUserId: string,
  year: number = currentBmYear(),
): Promise<ContainerWithCount[]> {
  const rows = await dbAdmin
    .select({
      id: containers.id,
      name: containers.name,
      type: containers.type,
      size: containers.size,
      notes: containers.notes,
      itemCount: count(packingItemPlacements.id),
    })
    .from(containers)
    .leftJoin(
      packingItemPlacements,
      and(
        eq(packingItemPlacements.containerId, containers.id),
        eq(packingItemPlacements.year, year),
        eq(packingItemPlacements.supabaseUserId, supabaseUserId),
      ),
    )
    .where(eq(containers.supabaseUserId, supabaseUserId))
    .groupBy(containers.id)
    .orderBy(containers.name);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type,
    size: row.size,
    notes: row.notes,
    itemCount: Number(row.itemCount),
  }));
}

export async function createContainer(
  supabaseUserId: string,
  input: { name: string; type?: string; size?: string | null; notes?: string | null },
): Promise<{ id: string }> {
  const [row] = await dbAdmin
    .insert(containers)
    .values({
      supabaseUserId,
      name: input.name,
      type: input.type ?? "other",
      size: input.size ?? null,
      notes: input.notes ?? null,
    })
    .returning({ id: containers.id });
  if (!row) throw new Error("createContainer: insert returned no row");
  return row;
}

export async function updateContainer(
  supabaseUserId: string,
  id: string,
  input: { name?: string; type?: string; size?: string | null; notes?: string | null },
): Promise<ContainerRow | null> {
  const patch: Partial<{ name: string; type: string; size: string | null; notes: string | null }> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.type !== undefined) patch.type = input.type;
  if (input.size !== undefined) patch.size = input.size;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (Object.keys(patch).length === 0) {
    const [existing] = await dbAdmin
      .select({
        id: containers.id,
        name: containers.name,
        type: containers.type,
        size: containers.size,
        notes: containers.notes,
      })
      .from(containers)
      .where(and(eq(containers.id, id), eq(containers.supabaseUserId, supabaseUserId)))
      .limit(1);
    return existing ?? null;
  }

  const [row] = await dbAdmin
    .update(containers)
    .set(patch)
    .where(and(eq(containers.id, id), eq(containers.supabaseUserId, supabaseUserId)))
    .returning({
      id: containers.id,
      name: containers.name,
      type: containers.type,
      size: containers.size,
      notes: containers.notes,
    });
  return row ?? null;
}

/**
 * Sets placed items' status to `have`, then deletes the container (placements cascade).
 */
export async function deleteContainer(supabaseUserId: string, id: string): Promise<boolean> {
  return dbAdmin.transaction(async (tx) => {
    const [owned] = await tx
      .select({ id: containers.id })
      .from(containers)
      .where(and(eq(containers.id, id), eq(containers.supabaseUserId, supabaseUserId)))
      .limit(1);
    if (!owned) return false;

    const placements = await tx
      .select({ slug: packingItemPlacements.slug, year: packingItemPlacements.year })
      .from(packingItemPlacements)
      .where(and(eq(packingItemPlacements.containerId, id), eq(packingItemPlacements.supabaseUserId, supabaseUserId)));

    if (placements.length > 0) {
      await tx
        .insert(packingItemStatus)
        .values(
          placements.map((placement) => ({
            supabaseUserId,
            slug: placement.slug,
            year: placement.year,
            status: "have",
          })),
        )
        .onConflictDoUpdate({
          target: [packingItemStatus.supabaseUserId, packingItemStatus.slug, packingItemStatus.year],
          set: { status: "have", updatedAt: sql`now()` },
        });
    }

    await tx.delete(containers).where(and(eq(containers.id, id), eq(containers.supabaseUserId, supabaseUserId)));
    return true;
  });
}

/** Place or move a slug into a container; status becomes `packed`. */
export async function placePackingItem(
  supabaseUserId: string,
  input: { slug: string; containerId: string; year?: number },
): Promise<void> {
  const year = input.year ?? currentBmYear();
  await dbAdmin.transaction(async (tx) => {
    await assertOwnedContainer(tx, supabaseUserId, input.containerId);
    await tx
      .insert(packingItemPlacements)
      .values({
        supabaseUserId,
        slug: input.slug,
        year,
        containerId: input.containerId,
      })
      .onConflictDoUpdate({
        target: [packingItemPlacements.supabaseUserId, packingItemPlacements.slug, packingItemPlacements.year],
        set: { containerId: input.containerId, updatedAt: sql`now()` },
      });
    await upsertStatusPacked(tx, supabaseUserId, input.slug, year);
  });
}

/** Alias — place with a different containerId is a move. */
export const movePackingItem = placePackingItem;

/** Remove placement; status becomes `have`. */
export async function unpackPackingItem(
  supabaseUserId: string,
  input: { slug: string; year?: number },
): Promise<boolean> {
  const year = input.year ?? currentBmYear();
  return dbAdmin.transaction(async (tx) => {
    const deleted = await tx
      .delete(packingItemPlacements)
      .where(
        and(
          eq(packingItemPlacements.supabaseUserId, supabaseUserId),
          eq(packingItemPlacements.slug, input.slug),
          eq(packingItemPlacements.year, year),
        ),
      )
      .returning({ id: packingItemPlacements.id });
    if (deleted.length === 0) return false;
    await upsertStatusHave(tx, supabaseUserId, input.slug, year);
    return true;
  });
}

export async function loadPlacementMap(
  supabaseUserId: string,
  year: number,
): Promise<Map<string, { containerId: string; containerName: string }>> {
  const rows = await dbAdmin
    .select({
      slug: packingItemPlacements.slug,
      containerId: packingItemPlacements.containerId,
      containerName: containers.name,
    })
    .from(packingItemPlacements)
    .innerJoin(containers, eq(containers.id, packingItemPlacements.containerId))
    .where(and(eq(packingItemPlacements.supabaseUserId, supabaseUserId), eq(packingItemPlacements.year, year)));

  return new Map(rows.map((row) => [row.slug, { containerId: row.containerId, containerName: row.containerName }]));
}

export function withPlacements(
  items: ResolvedItem[],
  placementBySlug: Map<string, { containerId: string; containerName: string }>,
): ResolvedItemWithPlacement[] {
  return items.map((item) => {
    const placement = placementBySlug.get(item.slug);
    return {
      ...item,
      containerId: placement?.containerId ?? null,
      containerName: placement?.containerName ?? null,
    };
  });
}
