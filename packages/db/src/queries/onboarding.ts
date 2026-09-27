import { and, eq, type SQL } from "drizzle-orm";

import { dbAdmin } from "../client";
import { checklistItems, memberChecklistProgress } from "../schema/checklists";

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
  if (filters.year !== undefined) conditions.push(eq(memberChecklistProgress.year, filters.year));

  return dbAdmin.query.memberChecklistProgress.findMany({
    where: and(...conditions),
    orderBy: [memberChecklistProgress.year, memberChecklistProgress.userId, memberChecklistProgress.id],
    limit: filters.limit,
    offset: filters.offset,
  });
}

export type UpsertOnboardingProgressInput = {
  orgId: string;
  userId: string;
  itemId: string;
  completed: boolean;
  year: number;
};

/**
 * Mark a checklist item complete/incomplete for a member (upsert on the
 * `(userId, itemId, year)` key). The item id is client-supplied, so it is
 * checked against the caller's org before writing (PLA-1259).
 */
export async function upsertOnboardingProgress(input: UpsertOnboardingProgressInput) {
  const item = await dbAdmin.query.checklistItems.findFirst({
    columns: { id: true },
    where: and(eq(checklistItems.id, input.itemId), eq(checklistItems.orgId, input.orgId)),
  });
  if (!item) return { ok: false as const, code: "not_found" as const };

  const updatedAt = new Date().toISOString();
  const [row] = await dbAdmin
    .insert(memberChecklistProgress)
    .values({
      userId: input.userId,
      itemId: input.itemId,
      completed: input.completed,
      year: input.year,
      orgId: input.orgId,
      updatedAt,
    })
    .onConflictDoUpdate({
      target: [memberChecklistProgress.userId, memberChecklistProgress.itemId, memberChecklistProgress.year],
      set: { completed: input.completed, updatedAt },
    })
    .returning();
  if (!row) return { ok: false as const, code: "not_found" as const };
  return { ok: true as const, value: row };
}
