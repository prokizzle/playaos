import { and, eq, type SQL, sql } from "drizzle-orm";

import { dbAdmin } from "../client";
import type { Tx } from "../plan-limits";
import {
  checklistCategories,
  checklistItems,
  memberChecklistProgress,
  memberCustomChecklistItems,
} from "../schema/checklists";
import { excludeDraftEventRows, yearOrEventRows } from "./annual-rows";

type ChecklistItemFilters = {
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

type OnboardingProgressFilters = {
  /** Filter to a single member. */
  userId?: string;
  /** Filter by camp year. */
  year?: number;
  /** Filter to one canonical event. When omitted, returns annual and event progress. */
  eventId?: string;
  /** Leave out rows of draft events, for a caller who cannot see drafts (ADR-128). */
  hideDraftEvents?: boolean;
  /** Max rows to return (pagination). */
  limit?: number;
  /** Rows to skip (pagination). */
  offset?: number;
};

/** List org-scoped onboarding checklist items (with category). */
export async function listChecklistItems(orgId: string, filters: ChecklistItemFilters = {}) {
  return dbAdmin.query.checklistItems.findMany({
    where: eq(checklistItems.orgId, orgId),
    with: {
      checklistCategory: {
        columns: { id: true, name: true, sortOrder: true },
      },
    },
    orderBy: [checklistItems.sortOrder, checklistItems.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** List member onboarding checklist progress, scoped to org. */
export async function listOnboardingProgress(orgId: string, filters: OnboardingProgressFilters = {}) {
  const conditions: SQL[] = [eq(memberChecklistProgress.orgId, orgId)];

  if (filters.userId !== undefined) conditions.push(eq(memberChecklistProgress.userId, filters.userId));
  const scope = yearOrEventRows(memberChecklistProgress, filters);
  if (scope) conditions.push(scope);
  if (filters.hideDraftEvents) conditions.push(excludeDraftEventRows(memberChecklistProgress, orgId));

  return dbAdmin.query.memberChecklistProgress.findMany({
    where: and(...conditions),
    orderBy: [memberChecklistProgress.year, memberChecklistProgress.userId, memberChecklistProgress.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/** List a member's custom checklist items for a year, scoped to org (PLA-1340). */
export async function listMemberCustomChecklistItems(
  orgId: string,
  filters: {
    userId?: string;
    year?: number;
    eventId?: string;
    hideDraftEvents?: boolean;
    limit?: number;
    offset?: number;
  } = {},
  tx?: Tx,
) {
  const conditions: SQL[] = [eq(memberCustomChecklistItems.orgId, orgId)];
  if (filters.userId !== undefined) conditions.push(eq(memberCustomChecklistItems.userId, filters.userId));
  const scope = yearOrEventRows(memberCustomChecklistItems, filters);
  if (scope) conditions.push(scope);
  if (filters.hideDraftEvents) conditions.push(excludeDraftEventRows(memberCustomChecklistItems, orgId));

  return (tx ?? dbAdmin).query.memberCustomChecklistItems.findMany({
    where: and(...conditions),
    orderBy: [memberCustomChecklistItems.year, memberCustomChecklistItems.categoryId, memberCustomChecklistItems.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

export type UpsertOnboardingProgressInput = {
  orgId: string;
  userId: string;
  itemId: string;
  completed: boolean;
} & ({ eventId: string; year?: never } | { eventId?: null; year: number });

/**
 * Mark a checklist item complete/incomplete for a member (upsert on the
 * annual `(orgId, userId, itemId, year)` or event `(orgId, eventId, userId, itemId)` key.
 * The item id is client-supplied, so it is
 * checked against the caller's org before writing (PLA-1259).
 */
export async function upsertOnboardingProgress(input: UpsertOnboardingProgressInput, tx?: Tx) {
  const db = tx ?? dbAdmin;
  const item = await db.query.checklistItems.findFirst({
    columns: { id: true },
    where: and(eq(checklistItems.id, input.itemId), eq(checklistItems.orgId, input.orgId)),
  });
  if (!item) return { ok: false as const, code: "not_found" as const };

  const updatedAt = new Date().toISOString();
  const [row] = await db
    .insert(memberChecklistProgress)
    .values({
      userId: input.userId,
      itemId: input.itemId,
      completed: input.completed,
      eventId: input.eventId ?? null,
      year: input.eventId ? null : input.year,
      orgId: input.orgId,
      updatedAt,
    })
    .onConflictDoUpdate({
      target: input.eventId
        ? [
            memberChecklistProgress.orgId,
            memberChecklistProgress.eventId,
            memberChecklistProgress.userId,
            memberChecklistProgress.itemId,
          ]
        : [
            memberChecklistProgress.orgId,
            memberChecklistProgress.userId,
            memberChecklistProgress.itemId,
            memberChecklistProgress.year,
          ],
      targetWhere: input.eventId ? sql`event_id IS NOT NULL` : sql`event_id IS NULL`,
      set: { completed: input.completed, updatedAt },
    })
    .returning();
  if (!row) return { ok: false as const, code: "not_found" as const };
  return { ok: true as const, value: row };
}

/** Create a personal checklist item only in a category belonging to this camp. */
export async function createMemberCustomChecklistItem(
  input: {
    orgId: string;
    userId: string;
    categoryId: string;
    name: string;
  } & ({ eventId: string; year?: never } | { eventId?: null; year: number }),
  tx?: Tx,
) {
  const db = tx ?? dbAdmin;
  const category = await db.query.checklistCategories.findFirst({
    columns: { id: true },
    where: and(eq(checklistCategories.id, input.categoryId), eq(checklistCategories.orgId, input.orgId)),
  });
  if (!category) return null;
  const [row] = await db
    .insert(memberCustomChecklistItems)
    .values({ ...input, eventId: input.eventId ?? null, year: input.eventId ? null : input.year, completed: false })
    .returning();
  return row ?? null;
}

/** Ownership remains restricted to the acting member, including camp admins. */
export async function updateMemberCustomChecklistItem(
  input: {
    orgId: string;
    userId: string;
    itemId: string;
    completed: boolean;
  },
  tx?: Tx,
) {
  const [row] = await (tx ?? dbAdmin)
    .update(memberCustomChecklistItems)
    .set({ completed: input.completed, updatedAt: new Date().toISOString() })
    .where(
      and(
        eq(memberCustomChecklistItems.id, input.itemId),
        eq(memberCustomChecklistItems.orgId, input.orgId),
        eq(memberCustomChecklistItems.userId, input.userId),
      ),
    )
    .returning();
  return row ?? null;
}

export async function deleteMemberCustomChecklistItem(
  input: { orgId: string; userId: string; itemId: string },
  tx?: Tx,
) {
  const [row] = await (tx ?? dbAdmin)
    .delete(memberCustomChecklistItems)
    .where(
      and(
        eq(memberCustomChecklistItems.id, input.itemId),
        eq(memberCustomChecklistItems.orgId, input.orgId),
        eq(memberCustomChecklistItems.userId, input.userId),
      ),
    )
    .returning({ id: memberCustomChecklistItems.id });
  return row ?? null;
}
