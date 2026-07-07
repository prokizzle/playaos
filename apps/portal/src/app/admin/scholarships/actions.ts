"use server";

import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { discountCodes, scholarships } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { assertValidScholarshipTransition, type ScholarshipStatus } from "@playa-os/portal-data/contracts";
import {
  hasSucceededPayment,
  NO_SUCCEEDED_PAYMENT_MESSAGE,
  PAYMENT_LOOKUP_DEGRADED_MESSAGE,
} from "@playa-os/portal-data/payments/succeeded-payments";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import {
  deactivateDiscountCode,
  reactivateDiscountCode,
  syncDiscountCodeUsage,
} from "@playa-os/portal-data/services/scholarship-sync";
import { invalidate } from "@playa-os/portal-infra/cache";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
}

/**
 * Combined finance + admin gate. The page-level check still gates entry,
 * but server actions must enforce the same role internally — direct
 * action invocation would otherwise bypass the UI redirect.
 */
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

/**
 * V3: derive year from the camp's active year, not server clock. Returns
 * null when no active year exists — callers should short-circuit.
 */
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

      let discountCode: { id: string };
      try {
        const [result] = await dbAdmin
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

      const [scholarship] = await dbAdmin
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

      // V1: scope SELECT by orgId so a cross-tenant scholarshipId can't
      // surface another org's row.
      const existing = await dbAdmin.query.scholarships.findFirst({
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

      const [scholarship] = await dbAdmin
        .update(scholarships)
        .set({ status, usedAt })
        // V1: org-scope the UPDATE too.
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

export async function markScholarshipExpired(scholarshipId: string): Promise<void> {
  // Reuse the gated path so a direct call can't bypass the role check.
  const result = await updateScholarshipStatus(scholarshipId, "expired");
  if (!result.success) {
    logError(result.error, { action: "markScholarshipExpired" });
  }
}

export async function markScholarshipUsed(scholarshipId: string): Promise<void> {
  const { orgId } = await requireFinanceAdminContext();

  // Resolve the scholarship's member (org-scoped) so we can verify they have a succeeded
  // payment before allowing the "used" transition.
  const scholarship = await dbAdmin.query.scholarships.findFirst({
    where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
    columns: { userId: true },
  });
  if (!scholarship?.userId) {
    logError(new NotFoundError("scholarship", scholarshipId), { action: "markScholarshipUsed" });
    return;
  }

  // "used" requires a succeeded payment. Keep two failure modes distinct: a real
  // precondition miss (a workflow race with the Givebutter webhook → friendly banner) vs.
  // an infra failure on the read itself (RLS/network → distinct banner so the admin
  // retries instead of assuming the member has no payment).
  let userHasSucceededPayment = false;
  let paymentLookupFailed = false;
  try {
    userHasSucceededPayment = await hasSucceededPayment(dbAdmin, scholarship.userId, orgId);
  } catch (paymentLookupError) {
    logError(paymentLookupError, {
      action: "markScholarshipUsed",
      extra: { step: "hasSucceededPayment", scholarshipId, userId: scholarship.userId },
    });
    paymentLookupFailed = true;
  }

  // redirect() throws NEXT_REDIRECT internally — must live outside any try/catch.
  if (paymentLookupFailed) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(PAYMENT_LOOKUP_DEGRADED_MESSAGE)}`);
  }
  if (!userHasSucceededPayment) {
    redirect(`/admin/scholarships?error=${encodeURIComponent(NO_SUCCEEDED_PAYMENT_MESSAGE)}`);
  }

  const result = await updateScholarshipStatus(scholarshipId, "used");
  if (!result.success) {
    logError(result.error, { action: "markScholarshipUsed" });
  }
}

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
      const existing = await dbAdmin.query.scholarships.findFirst({
        where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
        columns: { id: true, discountCodeId: true },
      });
      if (!existing) throw new NotFoundError("scholarship", scholarshipId);

      await dbAdmin.delete(scholarships).where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)));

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

      const scholarshipRows = await dbAdmin.query.scholarships.findMany({
        // V1: scope the read by orgId.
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
