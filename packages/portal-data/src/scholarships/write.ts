import type { DbSchema } from "@playa-os/db/client";
import { discountCodes, profiles, scholarships } from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertValidScholarshipTransition, type ScholarshipStatus } from "../contracts/scholarship-status";
import { hasSucceededPayment, NO_SUCCEEDED_PAYMENT_MESSAGE } from "../payments/succeeded-payments";
import { getActiveYear } from "../queries/active-year";
import {
  deactivateDiscountCode,
  reactivateDiscountCode,
  syncDiscountCodeUsage,
  syncScholarshipCodeToGivebutter,
} from "../services/scholarship-sync";

type Db = PostgresJsDatabase<DbSchema>;

export type ScholarshipWriteErrorCode = "not_found" | "conflict" | "validation" | "upstream" | "internal";

export interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
  year?: number;
}

type Result<T> = { ok: true; value: T } | { ok: false; code: ScholarshipWriteErrorCode; error: string };

/** Best-effort removal of a locally-created code; never masks the original error. */
async function bestEffortDeleteCode(db: Db, codeId: string, orgId: string): Promise<void> {
  try {
    await db.delete(discountCodes).where(and(eq(discountCodes.id, codeId), eq(discountCodes.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "scholarships/create", extra: { step: "compensateCode", codeId, orgId } });
  }
}

/**
 * Create a scholarship's discount code + scholarship row (PLA-1266, gap G11).
 * Ported from the portal admin action so the API and the action share one flow:
 * the code is pushed to Givebutter and rolled back if the scholarship insert
 * fails, so a live promo code never outlives a missing scholarship.
 */
export async function createScholarship(input: {
  db: Db;
  orgId: string;
  data: CreateScholarshipInput;
}): Promise<Result<typeof scholarships.$inferSelect>> {
  const { db, orgId, data } = input;
  const year = data.year ?? (await getActiveYear(orgId))?.year ?? null;
  if (!year) return { ok: false, code: "conflict", error: "No active camp year" };

  // The caller supplies userId; verify it names a profile in this org so a
  // scholarship can't be attached to another tenant's member.
  const member = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.id, data.userId), eq(profiles.orgId, orgId)),
  });
  if (!member) return { ok: false, code: "validation", error: "Member not found in this organization" };

  const code = data.promoCode.toUpperCase();

  let created: { id: string } | undefined;
  try {
    [created] = await db
      .insert(discountCodes)
      .values({
        code,
        description: "Scholarship discount",
        discountType: "fixed",
        discountValue: data.discountAmount.toString(),
        appliesTo: ["base_dues"],
        maxUses: 1,
        currentUses: 0,
        year,
        isActive: true,
        orgId,
      })
      .returning({ id: discountCodes.id });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: "conflict", error: `Promo code "${code}" already exists` };
    logError(err, { action: "scholarships/create", extra: { step: "insertDiscountCode", orgId } });
    return { ok: false, code: "internal", error: "Failed to create discount code" };
  }
  if (!created) return { ok: false, code: "internal", error: "Failed to create discount code" };

  try {
    await syncScholarshipCodeToGivebutter(created.id, orgId);
  } catch (gbErr) {
    await bestEffortDeleteCode(db, created.id, orgId);
    logError(gbErr, { action: "scholarships/create", extra: { step: "syncToGivebutter", orgId } });
    return {
      ok: false,
      code: "upstream",
      error: "Couldn't create the Givebutter discount code. Check the Givebutter integration and try again.",
    };
  }

  try {
    const [row] = await db
      .insert(scholarships)
      .values({
        userId: data.userId,
        promoCode: code,
        discountAmount: data.discountAmount.toString(),
        discountCodeId: created.id,
        reason: data.reason || null,
        year,
        status: "assigned",
        orgId,
      })
      .returning();
    // Throw (not return) so the catch below compensates the discount code.
    if (!row) throw new Error("Failed to insert scholarship");
    return { ok: true, value: row };
  } catch (scholarshipErr) {
    // Compensate: remove the code (local + Givebutter) so it can't apply at
    // checkout for a scholarship that was never created.
    await deactivateDiscountCode(created.id, orgId).catch(() => undefined);
    await bestEffortDeleteCode(db, created.id, orgId);
    logError(scholarshipErr, { action: "scholarships/create", extra: { step: "insertScholarship", orgId } });
    if (isUniqueViolation(scholarshipErr)) {
      return { ok: false, code: "conflict", error: "Scholarship already exists" };
    }
    return { ok: false, code: "internal", error: "Failed to create scholarship" };
  }
}

/** Move a scholarship between assigned/used/expired, syncing its discount code. */
export async function updateScholarshipStatus(input: {
  db: Db;
  orgId: string;
  scholarshipId: string;
  status: ScholarshipStatus;
}): Promise<Result<typeof scholarships.$inferSelect>> {
  const { db, orgId, scholarshipId, status } = input;
  try {
    const existing = await db.query.scholarships.findFirst({
      where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
      columns: { id: true, userId: true, year: true, discountCodeId: true, status: true },
    });
    if (!existing) return { ok: false, code: "not_found", error: "Scholarship not found" };

    try {
      assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);
    } catch (err) {
      return { ok: false, code: "conflict", error: err instanceof Error ? err.message : "Invalid status transition" };
    }

    // "used" requires a succeeded payment (same precondition as the portal's
    // markScholarshipUsed flow).
    if (status === "used") {
      const paid = await hasSucceededPayment(db, existing.userId, orgId);
      if (!paid) return { ok: false, code: "conflict", error: NO_SUCCEEDED_PAYMENT_MESSAGE };
    }

    const usedAt = status === "used" ? new Date().toISOString() : null;

    // Compare-and-set on the status we validated, so a concurrent change cannot
    // turn this into a stale transition.
    const [row] = await db
      .update(scholarships)
      .set({ status, usedAt })
      .where(
        and(
          eq(scholarships.id, scholarshipId),
          eq(scholarships.orgId, orgId),
          eq(scholarships.status, existing.status),
        ),
      )
      .returning();
    if (!row) return { ok: false, code: "conflict", error: "Scholarship changed; reload and retry" };

    // Discount-code side effects run only for the winning CAS, so a lost race
    // cannot, e.g., double-count usage. The code is what applies at checkout;
    // the status row is already written, so a side-effect failure leaves the
    // code live against an expired/used row and is retried on the next write.
    // Guard against a stale side effect: another transition may have committed
    // between our CAS and here (e.g. expired -> assigned), so only sync when the
    // row still holds the status we just wrote.
    const current = await db.query.scholarships.findFirst({
      columns: { status: true },
      where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
    });
    // Best-effort after the committed write: a sync failure must not fail the
    // request (the status already changed) — it is retried on the next write.
    if (existing.discountCodeId && current?.status === status) {
      try {
        if (status === "used") {
          await syncDiscountCodeUsage(existing.discountCodeId, existing.userId, existing.year, orgId);
        } else if (status === "expired") {
          await deactivateDiscountCode(existing.discountCodeId, orgId);
        } else if (status === "assigned") {
          await reactivateDiscountCode(existing.discountCodeId, orgId);
        }
      } catch (err) {
        logError(err, {
          action: "scholarships/update-status",
          extra: { step: "discountCodeSync", orgId, scholarshipId, status },
        });
      }
    }
    return { ok: true, value: row };
  } catch (err) {
    logError(err, { action: "scholarships/update-status", extra: { orgId, scholarshipId, status } });
    return { ok: false, code: "internal", error: "Failed to update scholarship" };
  }
}

/** Delete a scholarship, deactivating its discount code first. */
export async function deleteScholarship(input: {
  db: Db;
  orgId: string;
  scholarshipId: string;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, scholarshipId } = input;
  try {
    const existing = await db.query.scholarships.findFirst({
      where: and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)),
      columns: { id: true, discountCodeId: true },
    });
    if (!existing) return { ok: false, code: "not_found", error: "Scholarship not found" };

    // Deactivate before deleting so a live code never outlives its row.
    if (existing.discountCodeId) await deactivateDiscountCode(existing.discountCodeId, orgId);

    await db.delete(scholarships).where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)));
    return { ok: true, value: { id: scholarshipId } };
  } catch (err) {
    logError(err, { action: "scholarships/delete", extra: { orgId, scholarshipId } });
    return { ok: false, code: "internal", error: "Failed to delete scholarship" };
  }
}
