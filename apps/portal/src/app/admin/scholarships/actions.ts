"use server";

import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { scholarships } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  hasSucceededPayment,
  NO_SUCCEEDED_PAYMENT_MESSAGE,
  PAYMENT_LOOKUP_DEGRADED_MESSAGE,
} from "@playa-os/portal-data/payments/succeeded-payments";
import {
  createScholarship as createScholarshipRecord,
  deleteScholarship as deleteScholarshipRecord,
  type ScholarshipWriteErrorCode,
  updateScholarshipStatus as updateScholarshipStatusRecord,
} from "@playa-os/portal-data/scholarships/write";
import { reconcileScholarshipCodes } from "@playa-os/portal-data/services/scholarship-sync";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { toPaymentScope } from "@/lib/finance-payments-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";
import { assertScholarshipWritable } from "@/lib/row-event-writable";

import { scholarshipsInScope } from "./page-data";

interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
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

function throwScholarshipError(code: ScholarshipWriteErrorCode, error: string): never {
  if (code === "not_found") throw new NotFoundError("scholarship");
  if (code === "conflict") throw new ConflictError(error);
  if (code === "validation" || code === "upstream") throw new ValidationError(error);
  throw new Error(error);
}

/**
 * Finance gate, then re-authorize the scope the page rendered, never the event cookie or the
 * active year (ADR-132, playa-0i3qp.11.2.19). The resolver's default write access refuses an
 * archived event.
 */
async function requireFinanceScholarshipScope(
  scopeToken: unknown,
): Promise<{ orgId: string; scope: RenderableEventScope }> {
  const { orgId, profileId, role } = await requireFinanceAdminContext();
  const scope = await resolveRenderedEventScope(
    financeScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
  );
  return { orgId, scope };
}

export async function createScholarship(scopeToken: string, input: CreateScholarshipInput) {
  return withErrorHandling(
    async () => {
      const { orgId, scope } = await requireFinanceScholarshipScope(scopeToken);
      const result = await createScholarshipRecord({
        db: dbAdmin,
        orgId,
        scope:
          scope.kind === "event" ? { kind: "event", eventId: scope.event.id } : { kind: "annual", year: scope.year },
        data: input,
      });
      if (!result.ok) throwScholarshipError(result.code, result.error);

      invalidateScholarshipCaches();
      // Fire-and-forget analytics; swallow rejection so it can't escape.
      track(input.userId, EVENTS.SCHOLARSHIP_CREATED, {
        promoCode: result.value.promoCode,
        discountAmount: input.discountAmount,
      }).catch(() => undefined);
      return result.value;
    },
    { action: "createScholarship" },
  );
}

export async function createScholarshipFromForm(scopeToken: string, formData: FormData): Promise<void> {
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

  const result = await createScholarship(scopeToken, {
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
      // An archived event's scholarships are read-only (ADR-132); markScholarshipExpired and
      // reactivateScholarship route through here. "used" is exempt: markScholarshipUsed records a
      // succeeded payment after the fact, and that follow-up must never be blocked. Pre-check: the
      // writer's transaction is shared with the REST API, so the check stays out of it.
      if (status !== "used") await assertScholarshipWritable(orgId, scholarshipId);

      const result = await updateScholarshipStatusRecord({ db: dbAdmin, orgId, scholarshipId, status });
      if (!result.ok) throwScholarshipError(result.code, result.error);

      invalidateScholarshipCaches();
      track(result.value.userId, EVENTS.SCHOLARSHIP_STATUS_UPDATED, { scholarshipId, status }).catch(() => undefined);
      return result.value;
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

export async function reactivateScholarship(scholarshipId: string): Promise<void> {
  // Same gated path as expiring: finance role check, org scoping, and the discount code
  // turns back on only after the status write lands.
  const result = await updateScholarshipStatus(scholarshipId, "assigned");
  if (!result.success) {
    logError(result.error, { action: "reactivateScholarship" });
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
      // deleteScholarshipFromForm routes through here. Pre-check, as above.
      await assertScholarshipWritable(orgId, scholarshipId);

      const result = await deleteScholarshipRecord({ db: dbAdmin, orgId, scholarshipId });
      if (!result.ok) throwScholarshipError(result.code, result.error);

      invalidateScholarshipCaches();
    },
    { action: "deleteScholarship" },
  );
}

export async function getScholarshipStats(scopeToken: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireFinanceAdminContext();
      // Read access: an archived event's totals stay readable, and this action writes nothing.
      const scope = await resolveRenderedEventScope(
        financeScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
        { access: "read" },
      );

      const scholarshipRows = await dbAdmin.query.scholarships.findMany({
        // V1: scope the read by orgId.
        where: and(scholarshipsInScope(toPaymentScope(scope)), eq(scholarships.orgId, orgId)),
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

/**
 * Admin refresh (PLA-938): reconcile local scholarship discount codes against Givebutter — backfill
 * missing links, re-create any that are absent from Givebutter, and report Givebutter-only codes.
 * Finance-admin gated. Returns the reconcile counts for the result banner.
 */
export async function refreshScholarshipsFromGivebutter() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();
      const result = await reconcileScholarshipCodes(orgId);
      invalidateScholarshipCaches();
      return result;
    },
    { action: "refreshScholarshipsFromGivebutter" },
  );
}
