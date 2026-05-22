"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertValidScholarshipTransition, type ScholarshipStatus } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { isUniqueViolation } from "@/lib/drizzle/errors";
import { discountCodes, scholarships } from "@/lib/drizzle/schema/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { logError } from "@/lib/errors/logger";
import { getActiveYear } from "@/lib/queries/active-year";
import { deactivateDiscountCode, reactivateDiscountCode, syncDiscountCodeUsage } from "@/lib/services/scholarship-sync";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
}

/** Combined finance + admin gate. Direct action invocation must enforce
 *  the same role internally so the UI redirect can't be bypassed. */
async function requireFinanceAdminContext() {
  const ctx = await requireAdminContext();
  if (!(await hasAdminRole("finance"))) {
    throw new ForbiddenError("Finance admin access required");
  }
  return ctx;
}

function invalidateScholarshipCaches() {
  invalidate.adminScholarships();
  invalidate.settingsDiscounts();
}

/** V3: derive year from active camp year, not server clock. */
async function activeYearOrNull(orgId: string): Promise<number | null> {
  const activeYear = await getActiveYear(orgId);
  return activeYear?.year ?? null;
}

export async function createScholarship(input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      const year = input.year ?? (await activeYearOrNull(orgId));
      if (!year) throw new NotFoundError("active camp year");
      const code = input.promoCode.toUpperCase();

      // 1. Create the discount_code entry first
      let discountCode: { id: string };
      try {
        const [result] = await db
          .insert(discountCodes)
          .values({
            code,
            description: "Scholarship discount",
            discountType: "fixed",
            discountValue: input.discountAmount.toString(),
            appliesTo: ["base_dues"],
            maxUses: 1,
            currentUses: 0,
            year,
            isActive: true,
            orgId,
          })
          .returning({ id: discountCodes.id });

        if (!result) throw new Error("Failed to create discount code");
        discountCode = result;
      } catch (err) {
        if (isUniqueViolation(err)) throw new ConflictError(`Promo code "${code}" already exists`);
        throw err;
      }

      // 2. Create the scholarship linked to the discount code
      const [scholarship] = await db
        .insert(scholarships)
        .values({
          userId: input.userId,
          promoCode: code,
          discountAmount: input.discountAmount.toString(),
          discountCodeId: discountCode.id,
          reason: input.reason || null,
          year,
          status: "assigned",
          orgId,
        })
        .returning();

      if (!scholarship) throw new NotFoundError("scholarship");

      invalidateScholarshipCaches();
      // Analytics is fire-and-forget; swallow rejection so it can't escape
      // as an unhandled promise rejection in the action's return path.
      track(input.userId, EVENTS.SCHOLARSHIP_CREATED, {
        promoCode: code,
        discountAmount: input.discountAmount,
      }).catch(() => undefined);
      return scholarship;
    },
    { action: "createScholarship" },
  );
}

/**
 * Form action for creating scholarships from the admin page form.
 * Delegates to createScholarship to avoid duplicating discount_code logic.
 */
export async function createScholarshipFromForm(formData: FormData): Promise<void> {
  // Validate FormData fields — blind casts let an empty userId, empty
  // promo code, or non-numeric amount slip through to the underlying
  // action and produce a noisy DB-shaped error.
  const userId = formData.get("user_id");
  const promoCode = formData.get("promo_code");
  const rawAmount = formData.get("discount_amount");
  const reason = formData.get("reason");

  if (typeof userId !== "string" || userId.length === 0) {
    logError(new Error("Missing user_id"), { action: "createScholarshipFromForm" });
    return;
  }
  if (typeof promoCode !== "string" || promoCode.trim().length === 0) {
    logError(new Error("Missing promo_code"), { action: "createScholarshipFromForm" });
    return;
  }
  const discountAmount = typeof rawAmount === "string" ? Number.parseFloat(rawAmount) : Number.NaN;
  if (!Number.isFinite(discountAmount) || discountAmount <= 0) {
    logError(new Error("Invalid discount_amount"), { action: "createScholarshipFromForm" });
    return;
  }

  const result = await createScholarship({
    userId,
    promoCode,
    discountAmount,
    reason: typeof reason === "string" && reason.length > 0 ? reason : undefined,
  });

  if (!result.success) {
    logError(result.error, { action: "createScholarshipFromForm" });
  }
}

export async function updateScholarshipStatus(scholarshipId: string, status: "assigned" | "used" | "expired") {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      // V1: scope SELECT by orgId.
      const existing = await db.query.scholarships.findFirst({
        where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
        columns: {
          id: true,
          userId: true,
          year: true,
          discountCodeId: true,
          status: true,
        },
      });
      if (!existing) throw new NotFoundError("scholarship", scholarshipId);

      assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);

      const usedAt = status === "used" ? new Date().toISOString() : null;

      const [scholarship] = await db
        .update(scholarships)
        .set({ status, usedAt })
        // V1: scope UPDATE too.
        .where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)))
        .returning();

      if (!scholarship) throw new NotFoundError("scholarship", scholarshipId);

      if (existing.discountCodeId) {
        if (status === "used") {
          await syncDiscountCodeUsage(existing.discountCodeId, existing.userId, existing.year, orgId);
        } else if (status === "expired") {
          await deactivateDiscountCode(existing.discountCodeId, orgId);
        } else if (status === "assigned") {
          await reactivateDiscountCode(existing.discountCodeId, orgId);
        }
      }

      invalidateScholarshipCaches();
      track(existing.userId, EVENTS.SCHOLARSHIP_STATUS_UPDATED, { scholarshipId, status }).catch(() => undefined);
      return scholarship;
    },
    { action: "updateScholarshipStatus" },
  );
}

/**
 * Form action for marking a scholarship as expired.
 */
export async function markScholarshipExpired(scholarshipId: string): Promise<void> {
  // Reuse the gated path so a direct call can't bypass the role check.
  const result = await updateScholarshipStatus(scholarshipId, "expired");
  if (!result.success) {
    logError(result.error, { action: "markScholarshipExpired" });
  }
}

/**
 * Form action for marking a scholarship as used manually.
 */
export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  const result = await updateScholarshipStatus(scholarshipId, "used");
  if (!result.success) {
    logError(result.error, { action: "markScholarshipUsed" });
  }
}

/**
 * Form action for deleting a scholarship from the admin page.
 */
export async function deleteScholarshipFromForm(scholarshipId: string): Promise<void> {
  const result = await deleteScholarship(scholarshipId);
  if (!result.success) {
    logError(result.error, { action: "deleteScholarshipFromForm" });
  }
}

export async function deleteScholarship(scholarshipId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      // V1: scope SELECT + DELETE by orgId.
      const existing = await db.query.scholarships.findFirst({
        where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
        columns: { id: true, discountCodeId: true },
      });
      if (!existing) throw new NotFoundError("scholarship", scholarshipId);

      await db.delete(scholarships).where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)));

      if (existing.discountCodeId) {
        await deactivateDiscountCode(existing.discountCodeId, orgId);
      }

      invalidateScholarshipCaches();
    },
    { action: "deleteScholarship" },
  );
}

export async function getScholarshipStats(year?: number) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();

      const targetYear = year ?? (await activeYearOrNull(orgId));
      if (!targetYear) return { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 };

      const scholarshipRows = await db.query.scholarships.findMany({
        // V1: scope by orgId.
        where: and(eq(scholarships.year, targetYear), eq(scholarships.orgId, orgId)),
        columns: {
          id: true,
          status: true,
          discountAmount: true,
        },
      });

      const stats = {
        totalAssigned: scholarshipRows.filter((s) => s.status === "assigned").length,
        totalUsed: scholarshipRows.filter((s) => s.status === "used").length,
        totalExpired: scholarshipRows.filter((s) => s.status === "expired").length,
        totalAmount: scholarshipRows.reduce((sum, s) => sum + Number(s.discountAmount), 0),
        usedAmount: scholarshipRows
          .filter((s) => s.status === "used")
          .reduce((sum, s) => sum + Number(s.discountAmount), 0),
      };

      return stats;
    },
    { action: "getScholarshipStats" },
  );
}
