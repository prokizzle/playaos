import { and, asc, count, eq, inArray, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import { containers } from "../schema/packing";
import { packingItemPlacements, packingItemStatus } from "../schema/packing-template";
import { currentBmYear } from "./bm";
import { canonicalPackingSlug, lockLiveCampItem, lockPackingYear } from "./packing-camp-lock";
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

/**
 * Lock order (everywhere, to avoid deadlocks): (1) the owned container row, (2) camp-item
 * advisory locks in sorted canonical-slug order (camp slugs only), (2b) the user's per-year packing
 * advisory lock (placement inserts and unpack-all only, see `packingYearLockKey`), (3) the user's
 * packing_item_placements row(s), (4) the matching packing_item_status row(s), each set in
 * (slug, year) order. `update` (container delete) conflicts with `share` (placing/moving into
 * the container), so a move and a delete serialize. Steps 3-4 cover every slug type: place/move
 * (placement upsert, then status upsert) and unpack (placement delete, then status upsert) already
 * write in that order, so a concurrent move of a template/personal item blocks on, and is
 * re-evaluated against, the row locks deleteContainer takes before restoring status.
 * Returns false when the container does not exist or is not owned by the user.
 */
async function lockOwnedContainer(
  tx: Tx,
  supabaseUserId: string,
  containerId: string,
  mode: "update" | "share",
): Promise<boolean> {
  const lock = mode === "update" ? sql`for update` : sql`for share`;
  const rows = await tx.execute(
    sql`select id from public.containers where id = ${containerId} and supabase_user_id = ${supabaseUserId} ${lock}`,
  );
  return rows.length > 0;
}

export class PackingContainerNotFoundError extends Error {
  constructor() {
    super("Container not found or not owned by user");
    this.name = "PackingContainerNotFoundError";
  }
}

async function assertOwnedContainer(tx: Tx, supabaseUserId: string, containerId: string): Promise<void> {
  if (!(await lockOwnedContainer(tx, supabaseUserId, containerId, "share"))) {
    throw new PackingContainerNotFoundError();
  }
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
    // Lock order: container row, then item locks (sorted). The container lock blocks new
    // placements into this container; item locks block moves out of it while we restore status.
    if (!(await lockOwnedContainer(tx, supabaseUserId, id, "update"))) return false;

    const readPlacements = () =>
      tx
        .select({ slug: packingItemPlacements.slug, year: packingItemPlacements.year })
        .from(packingItemPlacements)
        .where(
          and(eq(packingItemPlacements.containerId, id), eq(packingItemPlacements.supabaseUserId, supabaseUserId)),
        );

    // Lock every distinct canonical camp slug in sorted order (deterministic, so concurrent
    // deletes cannot deadlock). Legacy rows may hold non-canonical spellings; lock and write
    // status under the canonical one so we serialize with delete-by-slug.
    const candidates = await readPlacements();
    const slugsToLock = new Set<string>();
    for (const placement of candidates) {
      const canonical = canonicalPackingSlug(placement.slug);
      if (canonical !== null) slugsToLock.add(canonical);
    }
    const liveSlugs = new Set<string>();
    for (const slug of [...slugsToLock].sort()) {
      if (await lockLiveCampItem(tx, slug)) liveSlugs.add(slug);
    }

    // Re-read under the locks, with row locks (step 3) so a concurrent move of any slug type
    // (including non-camp slugs, which have no advisory lock) serializes with us. Under READ
    // COMMITTED, FOR UPDATE re-checks the container filter after waiting, so an item moved out
    // meanwhile drops out of this set and keeps its new status (`packed`).
    const survivors = await tx.execute(
      sql`select slug, year from public.packing_item_placements
        where container_id = ${id} and supabase_user_id = ${supabaseUserId}
        order by slug, year for update`,
    );
    const toRestore: { slug: string; year: number }[] = [];
    for (const placement of survivors as unknown as { slug: string; year: number }[]) {
      const canonical = canonicalPackingSlug(placement.slug);
      if (canonical !== null && liveSlugs.has(canonical)) toRestore.push({ slug: canonical, year: placement.year });
    }
    if (toRestore.length > 0) {
      // Step 4: lock the status rows in (slug, year) order before overwriting them.
      await tx.execute(
        sql`select 1 from public.packing_item_status
          where supabase_user_id = ${supabaseUserId}
            and slug in (${sql.join(
              [...new Set(toRestore.map((r) => r.slug))].map((slug) => sql`${slug}`),
              sql`, `,
            )})
          order by slug, year for update`,
      );
      await tx
        .insert(packingItemStatus)
        .values(
          toRestore.map((placement) => ({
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

/**
 * Place or move a slug into a container; status becomes `packed`. Returns false when the write was
 * skipped (malformed slug or camp item gone), true when written.
 */
export async function placePackingItem(
  supabaseUserId: string,
  input: { slug: string; containerId: string; year?: number },
): Promise<boolean> {
  const year = input.year ?? currentBmYear();
  return dbAdmin.transaction(async (tx) => {
    await assertOwnedContainer(tx, supabaseUserId, input.containerId);
    // Skip when the camp item was deleted concurrently, so no orphan placement/status is left behind.
    // Persist the canonical slug so delete-by-slug cleanup matches; a malformed `camp:` slug can
    // never reference a real item, so skip rather than write an unreachable row.
    const slug = canonicalPackingSlug(input.slug);
    if (slug === null) return false;
    if (!(await lockLiveCampItem(tx, slug))) return false;
    // Serializes with unpackAllForYear: a placement inserted during the reset would keep its bag
    // while the reset turned its new `packed` status back to `have`.
    await lockPackingYear(tx, supabaseUserId, year);
    await tx
      .insert(packingItemPlacements)
      .values({
        supabaseUserId,
        slug,
        year,
        containerId: input.containerId,
      })
      .onConflictDoUpdate({
        target: [packingItemPlacements.supabaseUserId, packingItemPlacements.slug, packingItemPlacements.year],
        set: { containerId: input.containerId, updatedAt: sql`now()` },
      });
    await upsertStatusPacked(tx, supabaseUserId, slug, year);
    return true;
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
  // Same canonical spelling placePackingItem persists, so place(X) then unpack(X) round-trips.
  const slug = canonicalPackingSlug(input.slug);
  if (slug === null) return false;
  return dbAdmin.transaction(async (tx) => {
    // Take the camp-item lock before touching tracking rows so a concurrent camp-item delete
    // cannot interleave with the status upsert below.
    const live = await lockLiveCampItem(tx, slug);
    const deleted = await tx
      .delete(packingItemPlacements)
      .where(
        and(
          eq(packingItemPlacements.supabaseUserId, supabaseUserId),
          eq(packingItemPlacements.slug, slug),
          eq(packingItemPlacements.year, year),
        ),
      )
      .returning({ id: packingItemPlacements.id });
    if (deleted.length === 0) return false;
    // Item gone: the placement is removed above, but do not recreate a status row for it.
    if (live) await upsertStatusHave(tx, supabaseUserId, slug, year);
    return true;
  });
}

export interface UnpackAllResult {
  /** Status rows moved from `packed` to `have`. */
  unpacked: number;
  /** Placement rows deleted. */
  unplaced: number;
}

/**
 * "Unpack everything for the next event" (playa-0i3qp.11.64). Personal packing is per year and
 * shared by every event and camp in it (ADR-071), so one transaction resets the year: every
 * `packed` status becomes `have` and every placement is deleted. `need`, `nope`, `camp_has` and
 * member notes are untouched, as are other years and other users. `year` comes from the caller's
 * resolved scope; there is no clock default.
 *
 * Lock order matches the rest of this file: the per-year packing lock (step 2b), placement rows
 * (step 3), then status rows (step 4), each in (slug) order. The year lock makes a concurrent
 * place wait, so the reset never sees half of one; without it a placement inserted after the row
 * locks would survive while its status was reset. No container or camp-item lock is taken, so it
 * cannot cycle with deleteContainer or a camp-item delete (which removes placements before statuses).
 */
export async function unpackAllForYear(supabaseUserId: string, year: number): Promise<UnpackAllResult> {
  return dbAdmin.transaction(async (tx) => {
    await lockPackingYear(tx, supabaseUserId, year);
    await tx.execute(
      sql`select 1 from public.packing_item_placements
        where supabase_user_id = ${supabaseUserId} and year = ${year}
        order by slug for update`,
    );
    const unplaced = await tx
      .delete(packingItemPlacements)
      .where(and(eq(packingItemPlacements.supabaseUserId, supabaseUserId), eq(packingItemPlacements.year, year)))
      .returning({ id: packingItemPlacements.id });

    // Lock the packed rows in slug order (a top-level ORDER BY ... FOR UPDATE locks in that order),
    // then update exactly the ids it locked. Status writers do not take the year lock, so an UPDATE
    // that re-scanned by predicate would lock a row packed after the ordered SELECT, out of order (a
    // deadlock with deleteContainer, whose status scan spans years). FOR UPDATE re-checks
    // `status = 'packed'` after waiting for a lock (EvalPlanQual), so a row that stopped being
    // packed meanwhile is skipped, not reset.
    const locked = await tx
      .select({ id: packingItemStatus.id })
      .from(packingItemStatus)
      .where(
        and(
          eq(packingItemStatus.supabaseUserId, supabaseUserId),
          eq(packingItemStatus.year, year),
          eq(packingItemStatus.status, "packed"),
        ),
      )
      .orderBy(asc(packingItemStatus.slug))
      .for("update");
    if (locked.length > 0) {
      await tx
        .update(packingItemStatus)
        .set({ status: "have", updatedAt: sql`now()` })
        .where(
          inArray(
            packingItemStatus.id,
            locked.map((row) => row.id),
          ),
        );
    }

    return { unpacked: locked.length, unplaced: unplaced.length };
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
