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
