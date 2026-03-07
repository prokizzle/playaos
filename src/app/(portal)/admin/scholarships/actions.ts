"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { assertValidScholarshipTransition, type ScholarshipStatus } from "@/lib/contracts";
import { db } from "@/lib/drizzle";
import { discountCodes, scholarships } from "@/lib/drizzle/schema/schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { deactivateDiscountCode, reactivateDiscountCode, syncDiscountCodeUsage } from "@/lib/services/scholarship-sync";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
}

async function requireScholarshipRole() {
  const allowed = await hasAdminRole("finance");
  if (!allowed) throw new ForbiddenError("Finance admin access required");
}

function invalidateScholarshipCaches() {
  invalidate.adminScholarships();
  invalidate.settingsDiscounts();
}

export async function createScholarship(input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const { orgId } = await requireOrgContext();

      const year = input.year || new Date().getFullYear();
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
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("23505") || message.includes("duplicate") || message.includes("unique")) {
          throw new ConflictError(`Promo code "${code}" already exists`);
        }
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
      track(input.userId, EVENTS.SCHOLARSHIP_CREATED, { promoCode: code, discountAmount: input.discountAmount });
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
  const userId = formData.get("user_id") as string;
  const promoCode = formData.get("promo_code") as string;
  const discountAmount = parseFloat(formData.get("discount_amount") as string);
  const reason = formData.get("reason") as string;

  const result = await createScholarship({
    userId,
    promoCode,
    discountAmount,
    reason: reason || undefined,
  });

  if (!result.success) {
    logError(result.error, { action: "createScholarshipFromForm" });
  }
}

export async function updateScholarshipStatus(scholarshipId: string, status: "assigned" | "used" | "expired") {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();
      const { orgId } = await requireOrgContext();

      // Fetch scholarship to get discount_code_id
      const existing = await db.query.scholarships.findFirst({
        where: and(eq(scholarships.id, scholarshipId)),
        columns: {
          id: true,
          userId: true,
          year: true,
          discountCodeId: true,
          status: true,
        },
      });
      if (!existing) throw new NotFoundError("scholarship", scholarshipId);

      // Contract: Validate scholarship status transition
      assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);

      const usedAt = status === "used" ? new Date().toISOString() : null;

      const [scholarship] = await db
        .update(scholarships)
        .set({ status, usedAt })
        .where(eq(scholarships.id, scholarshipId))
        .returning();

      if (!scholarship) throw new NotFoundError("scholarship", scholarshipId);

      // Sync linked discount_code lifecycle
      if (existing.discountCodeId) {
        if (status === "used") {
          await syncDiscountCodeUsage(existing.discountCodeId, existing.userId, existing.year, orgId);
        } else if (status === "expired") {
          await deactivateDiscountCode(existing.discountCodeId);
        } else if (status === "assigned") {
          await reactivateDiscountCode(existing.discountCodeId);
        }
      }

      invalidateScholarshipCaches();
      track(existing.userId, EVENTS.SCHOLARSHIP_STATUS_UPDATED, { scholarshipId, status });
      return scholarship;
    },
    { action: "updateScholarshipStatus" },
  );
}

/**
 * Form action for marking a scholarship as expired.
 */
export async function markScholarshipExpired(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  // Fetch scholarship to get discount_code_id and current status
  const existing = await db.query.scholarships.findFirst({
    where: eq(scholarships.id, scholarshipId),
    columns: { id: true, discountCodeId: true, status: true },
  });

  if (!existing) {
    logError(new Error("Scholarship not found"), { action: "markScholarshipExpired" });
    return;
  }

  // Contract: Validate scholarship status transition
  assertValidScholarshipTransition(existing.status as ScholarshipStatus, "expired");

  try {
    await db.update(scholarships).set({ status: "expired" }).where(eq(scholarships.id, scholarshipId));
  } catch (err) {
    logError(err instanceof Error ? err : new Error(String(err)), { action: "markScholarshipExpired" });
    return;
  }

  if (existing.discountCodeId) {
    await deactivateDiscountCode(existing.discountCodeId);
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for marking a scholarship as used manually.
 */
export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  // Fetch scholarship to get discount_code_id, user info, and current status
  const existing = await db.query.scholarships.findFirst({
    where: eq(scholarships.id, scholarshipId),
    columns: {
      id: true,
      userId: true,
      year: true,
      discountCodeId: true,
      status: true,
    },
  });

  if (!existing) {
    logError(new Error("Scholarship not found"), { action: "markScholarshipUsed" });
    return;
  }

  // Contract: Validate scholarship status transition
  assertValidScholarshipTransition(existing.status as ScholarshipStatus, "used");

  try {
    await db
      .update(scholarships)
      .set({ status: "used", usedAt: new Date().toISOString() })
      .where(eq(scholarships.id, scholarshipId));
  } catch (err) {
    logError(err instanceof Error ? err : new Error(String(err)), { action: "markScholarshipUsed" });
    return;
  }

  // Sync linked discount code usage
  if (existing.discountCodeId) {
    // For form actions without full org context, get orgId from the scholarship
    const scholarshipRow = await db.query.scholarships.findFirst({
      where: eq(scholarships.id, scholarshipId),
      columns: { orgId: true },
    });
    if (scholarshipRow) {
      await syncDiscountCodeUsage(existing.discountCodeId, existing.userId, existing.year, scholarshipRow.orgId);
    }
  }

  invalidateScholarshipCaches();
}

/**
 * Form action for deleting a scholarship from the admin page.
 */
export async function deleteScholarshipFromForm(scholarshipId: string): Promise<void> {
  const allowed = await hasAdminRole("finance");
  if (!allowed) return;

  const result = await deleteScholarship(scholarshipId);
  if (!result.success) {
    logError(result.error, { action: "deleteScholarshipFromForm" });
  }
}

export async function deleteScholarship(scholarshipId: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();

      // Fetch scholarship first to get discount_code_id
      const existing = await db.query.scholarships.findFirst({
        where: eq(scholarships.id, scholarshipId),
        columns: { id: true, discountCodeId: true },
      });
      if (!existing) throw new NotFoundError("scholarship", scholarshipId);

      await db.delete(scholarships).where(eq(scholarships.id, scholarshipId));

      // Deactivate linked discount code (don't delete -- preserve audit trail)
      if (existing.discountCodeId) {
        await deactivateDiscountCode(existing.discountCodeId);
      }

      invalidateScholarshipCaches();
    },
    { action: "deleteScholarship" },
  );
}

export async function getScholarshipStats(year?: number) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      await requireScholarshipRole();

      const targetYear = year || new Date().getFullYear();

      const scholarshipRows = await db.query.scholarships.findMany({
        where: eq(scholarships.year, targetYear),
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
