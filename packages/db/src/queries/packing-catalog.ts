import { and, count, desc, eq, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import { packingCatalogItems, packingCatalogVotes } from "../schema/packing";

export interface PackingCatalogItem {
  id: string;
  name: string;
  category: string;
  tags: string[];
  description: string | null;
  defaultQty: number;
  unit: string | null;
  voteScore: number;
  createdAt: string | null;
}

export interface PackingCatalogItemWithVote extends PackingCatalogItem {
  userVote: number | null;
}

/** Browse active catalog items, sorted by vote score desc. Optional category filter. */
export async function listPackingCatalogItems(
  opts: { category?: string; supabaseUserId?: string } = {},
): Promise<PackingCatalogItemWithVote[]> {
  const filters = [eq(packingCatalogItems.status, "active")];
  if (opts.category) filters.push(eq(packingCatalogItems.category, opts.category));

  if (opts.supabaseUserId) {
    // Include the caller's vote
    const rows = await dbAdmin
      .select({
        id: packingCatalogItems.id,
        name: packingCatalogItems.name,
        category: packingCatalogItems.category,
        tags: packingCatalogItems.tags,
        description: packingCatalogItems.description,
        defaultQty: packingCatalogItems.defaultQty,
        unit: packingCatalogItems.unit,
        voteScore: packingCatalogItems.voteScore,
        createdAt: packingCatalogItems.createdAt,
        userVote: packingCatalogVotes.value,
      })
      .from(packingCatalogItems)
      .leftJoin(
        packingCatalogVotes,
        and(
          eq(packingCatalogVotes.catalogItemId, packingCatalogItems.id),
          eq(packingCatalogVotes.supabaseUserId, opts.supabaseUserId),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(packingCatalogItems.voteScore), desc(packingCatalogItems.createdAt));
    return rows.map((r) => ({ ...r, userVote: r.userVote ?? null }));
  }

  const rows = await dbAdmin
    .select({
      id: packingCatalogItems.id,
      name: packingCatalogItems.name,
      category: packingCatalogItems.category,
      tags: packingCatalogItems.tags,
      description: packingCatalogItems.description,
      defaultQty: packingCatalogItems.defaultQty,
      unit: packingCatalogItems.unit,
      voteScore: packingCatalogItems.voteScore,
      createdAt: packingCatalogItems.createdAt,
    })
    .from(packingCatalogItems)
    .where(and(...filters))
    .orderBy(desc(packingCatalogItems.voteScore), desc(packingCatalogItems.createdAt));
  return rows.map((r) => ({ ...r, userVote: null }));
}

const PACKING_CATEGORIES = [
  "shelter",
  "kitchen",
  "hydration",
  "power",
  "lighting",
  "clothing",
  "first_aid",
  "tools",
  "bike",
  "comfort",
  "other",
] as const;
export type PackingCategory = (typeof PACKING_CATEGORIES)[number];

export interface CreateCatalogItemInput {
  name: string;
  category: PackingCategory;
  tags?: string[];
  description?: string | null;
  defaultQty?: number;
  unit?: string | null;
}

/** Submit a catalog item (account-gated). */
export async function createPackingCatalogItem(
  supabaseUserId: string,
  input: CreateCatalogItemInput,
): Promise<{ id: string }> {
  const [row] = await dbAdmin
    .insert(packingCatalogItems)
    .values({
      submitterId: supabaseUserId,
      name: input.name,
      category: input.category,
      tags: input.tags ?? [],
      description: input.description ?? null,
      defaultQty: input.defaultQty ?? 1,
      unit: input.unit ?? null,
    })
    .returning({ id: packingCatalogItems.id });
  if (!row) throw new Error("createPackingCatalogItem: insert returned no row");
  return row;
}

/** Vote on a catalog item. Upserts — changes previous vote, doesn't stack. */
export async function voteOnCatalogItem(supabaseUserId: string, catalogItemId: string, value: 1 | -1): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    // SELECT inside the transaction to prevent TOCTOU races on concurrent votes.
    const [existing] = await tx
      .select({ id: packingCatalogVotes.id, value: packingCatalogVotes.value })
      .from(packingCatalogVotes)
      .where(
        and(
          eq(packingCatalogVotes.catalogItemId, catalogItemId),
          eq(packingCatalogVotes.supabaseUserId, supabaseUserId),
        ),
      )
      .limit(1)
      .for("update");

    const scoreDelta = existing
      ? value - existing.value // changing -1→+1 = +2, +1→-1 = -2, same→same = 0
      : value; // new vote = ±1

    if (existing) {
      if (existing.value === value) return; // same vote, no-op
      await tx.update(packingCatalogVotes).set({ value }).where(eq(packingCatalogVotes.id, existing.id));
      await tx
        .update(packingCatalogItems)
        .set({ voteScore: sql`${packingCatalogItems.voteScore} + ${scoreDelta}` })
        .where(eq(packingCatalogItems.id, catalogItemId));
    } else {
      const insertResult = await tx
        .insert(packingCatalogVotes)
        .values({ catalogItemId, supabaseUserId, value })
        .onConflictDoNothing({ target: [packingCatalogVotes.catalogItemId, packingCatalogVotes.supabaseUserId] })
        .returning({ id: packingCatalogVotes.id });

      // Only apply scoreDelta if we actually inserted — a concurrent tx may have
      // beaten us to it and already applied the score change.
      if (insertResult.length > 0) {
        await tx
          .update(packingCatalogItems)
          .set({ voteScore: sql`${packingCatalogItems.voteScore} + ${scoreDelta}` })
          .where(eq(packingCatalogItems.id, catalogItemId));
      }
    }
  });
}

/** List catalog categories with item counts. */
export async function listPackingCategories(): Promise<{ category: string; count: number }[]> {
  return dbAdmin
    .select({ category: packingCatalogItems.category, count: count() })
    .from(packingCatalogItems)
    .where(eq(packingCatalogItems.status, "active"))
    .groupBy(packingCatalogItems.category)
    .orderBy(packingCatalogItems.category);
}
