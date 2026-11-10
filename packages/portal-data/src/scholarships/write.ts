import { isEventFeatureEnabled } from "@playa-os/casl/features";
import type { DbSchema } from "@playa-os/db/client";
import {
  discountCodeEvents,
  discountCodes,
  eventParticipations,
  events,
  organizations,
  profiles,
  scholarships,
} from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { assertValidScholarshipTransition, type ScholarshipStatus } from "../contracts/scholarship-status";
import { assertEventWritable } from "../org/event-writable";
import { hasSucceededPayment, NO_SUCCEEDED_PAYMENT_MESSAGE } from "../payments/succeeded-payments";
import {
  deactivateDiscountCode,
  reactivateDiscountCode,
  revokeUnresolvedProviderCode,
  syncDiscountCodeUsage,
  syncReactivatedDiscountCode,
  syncScholarshipCodeToGivebutter,
} from "../services/scholarship-sync";
import { lockScholarshipEvent, lockScholarshipWriter } from "./write-locks";

type Db = PostgresJsDatabase<DbSchema>;

export type ScholarshipWriteErrorCode = "not_found" | "conflict" | "validation" | "forbidden" | "upstream" | "internal";

export interface CreateScholarshipInput {
  userId: string;
  promoCode: string;
  discountAmount: number;
  reason?: string;
}

/**
 * Resolved scope for a scholarship write (ADR-132). The caller resolves it first (the shared event
 * resolver for a published contract), so this module never guesses a year from the clock or the
 * active camp year. An event write stores `event_id` and no year; an annual write stores the year.
 */
export type ScholarshipWriteScope = { kind: "event"; eventId: string } | { kind: "annual"; year: number };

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
 * Whether the provider side of an abandoned code is taken care of, so its local row may be deleted.
 * A linked code was revoked by `deactivateDiscountCode`. A code created with an unresolved id is
 * looked up once more and revoked; if it still cannot be found, the deactivated local row is kept
 * as the tracking record of a live provider code nothing else names (playa-0i3qp.11.2.58 review).
 */
async function providerCodeRevoked(
  orgId: string,
  unresolvedCampaignId: string | undefined,
  code: string,
  scope: { eventId: string } | { year: number },
): Promise<boolean> {
  if (!unresolvedCampaignId) return true;
  const revoked = await revokeUnresolvedProviderCode({ orgId, campaignId: unresolvedCampaignId, code, scope }).catch(
    () => false,
  );
  if (!revoked) {
    logError(new Error("Abandoned scholarship code is live in Givebutter with an unresolved id; local row kept"), {
      action: "scholarships/create",
      extra: { step: "compensateUnresolvedProviderCode", orgId, campaignId: unresolvedCampaignId, code },
    });
  }
  return revoked;
}

/**
 * Create a scholarship's discount code + scholarship row (PLA-1266, gap G11).
 * Ported from the portal admin action so the API and the action share one flow:
 * the code is pushed to Givebutter (an event code to its event's Base Dues campaign, an annual one
 * to its year's, playa-0i3qp.11.4.12) and rolled back if the scholarship insert fails, so a live
 * promo code never outlives a missing scholarship.
 */
export async function createScholarship(input: {
  db: Db;
  orgId: string;
  scope: ScholarshipWriteScope;
  data: CreateScholarshipInput;
}): Promise<Result<typeof scholarships.$inferSelect>> {
  const { db, orgId, scope, data } = input;
  const eventId = scope.kind === "event" ? scope.eventId : null;
  const year = scope.kind === "annual" ? scope.year : null;
  if (eventId) {
    const [event, org] = await Promise.all([
      db.query.events.findFirst({ where: and(eq(events.orgId, orgId), eq(events.id, eventId)) }),
      db.query.organizations.findFirst({
        where: eq(organizations.id, orgId),
        columns: { preset: true, features: true },
      }),
    ]);
    if (!event) return { ok: false, code: "not_found", error: "Event not found in this organization" };
    // Fast-fail before the Givebutter push; the insert transaction below re-checks under lock.
    if (event.status === "archived") throw new EventReadOnlyError(eventId);
    if (event.status !== "published") {
      return { ok: false, code: "conflict", error: "Scholarships can only be created for published events" };
    }
    if (
      !isEventFeatureEnabled({
        orgFeatures: org?.features as Record<string, unknown> | null,
        orgPreset: org?.preset,
        eventPreset: event.preset,
        eventOverrides: event.featureOverrides,
        feature: "DuesPayments",
      })
    ) {
      return { ok: false, code: "forbidden", error: "Dues and payments are disabled for this event" };
    }
  }

  // The caller supplies userId; verify it names a profile in this org so a
  // scholarship can't be attached to another tenant's member.
  const member = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.id, data.userId), eq(profiles.orgId, orgId)),
  });
  if (!member) return { ok: false, code: "validation", error: "Member not found in this organization" };
  if (eventId) {
    // scholarships_event_participant_fkey: an event scholarship needs the member's participation row.
    // Check up front so a non-participant gets a 409, not an FK violation surfacing as a 500.
    const participation = await db.query.eventParticipations.findFirst({
      columns: { profileId: true },
      where: and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, data.userId),
      ),
    });
    if (!participation) return { ok: false, code: "conflict", error: "Member is not a participant of this event" };
  }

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

  const codeScope = scope.kind === "event" ? { eventId: scope.eventId } : { year: scope.year };
  // Set when Givebutter created the code but its id could not be resolved, so compensation below
  // can still find and revoke it.
  let unresolvedCampaignId: string | undefined;
  try {
    // Each scope syncs to the campaign mapped to its own Base Dues tier; no mapping keeps it local-only.
    const sync = await syncScholarshipCodeToGivebutter(created.id, orgId, codeScope);
    if (sync.reason === "id_unresolved") unresolvedCampaignId = sync.campaignId;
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
    const row = await db.transaction(async (tx) => {
      // ADR-132: an archived event takes no new scholarship. Lock order (event-row-lock-order.md):
      // org and member profile KEY SHARE, then the event SHARE held to commit, then the inserts.
      await lockScholarshipWriter(tx, orgId, data.userId);
      await assertEventWritable(tx, orgId, eventId);
      if (eventId) {
        await tx.insert(discountCodeEvents).values({ orgId, discountCodeId: created.id, eventId });
      }
      const [inserted] = await tx
        .insert(scholarships)
        .values({
          userId: data.userId,
          promoCode: code,
          discountAmount: data.discountAmount.toString(),
          discountCodeId: created.id,
          reason: data.reason || null,
          year,
          eventId,
          status: "assigned",
          orgId,
        })
        .returning();
      // Throw (not return) so the catch below compensates the discount code.
      if (!inserted) throw new Error("Failed to insert scholarship");
      return inserted;
    });
    return { ok: true, value: row };
  } catch (scholarshipErr) {
    // Compensate: remove the code (local + Givebutter) so it can't apply at
    // checkout for a scholarship that was never created.
    await deactivateDiscountCode(created.id, orgId).catch(() => undefined);
    if (await providerCodeRevoked(orgId, unresolvedCampaignId, code, codeScope)) {
      await bestEffortDeleteCode(db, created.id, orgId);
    }
    // The event was archived after the pre-check: the code is compensated, the refusal surfaces.
    if (scholarshipErr instanceof EventReadOnlyError) throw scholarshipErr;
    logError(scholarshipErr, { action: "scholarships/create", extra: { step: "insertScholarship", orgId } });
    if (isUniqueViolation(scholarshipErr)) {
      return { ok: false, code: "conflict", error: "Scholarship already exists" };
    }
    return { ok: false, code: "internal", error: "Failed to create scholarship" };
  }
}

/** Move a scholarship between assigned/used/expired, syncing its discount code. */
/** The row's event changed between the event lock and the row lock: the lock held is not its event's. */
const SCHOLARSHIP_MOVED = {
  ok: false as const,
  code: "conflict" as const,
  error: "Scholarship changed while it was being edited; reload and retry",
};

export async function updateScholarshipStatus(input: {
  db: Db;
  orgId: string;
  scholarshipId: string;
  status: ScholarshipStatus;
}): Promise<Result<typeof scholarships.$inferSelect>> {
  const { db, orgId, scholarshipId, status } = input;
  // A reassigned code's Givebutter re-create runs after commit (see syncReactivatedDiscountCode).
  const after: { reactivated?: { discountCodeId: string; eventId: string | null } } = {};
  try {
    const result = await db.transaction(async (tx) => {
      // ADR-132: expiring or reactivating an archived event's scholarship is an admin edit, refused
      // with the event held FOR SHARE to commit, taken before the row (lockScholarshipEvent). "used"
      // is exempt: it records a payment that already succeeded, the same money-truth rule as refund
      // reconciliation, so it takes no event lock.
      const held = status === "used" ? null : await lockScholarshipEvent(tx, orgId, scholarshipId);
      if (held === undefined) return { ok: false as const, code: "not_found" as const, error: "Scholarship not found" };
      // Lock the row so the status write and the discount-code side effects
      // commit atomically (PLA-1280).
      const [existing] = await tx
        .select({
          id: scholarships.id,
          userId: scholarships.userId,
          eventId: scholarships.eventId,
          year: scholarships.year,
          discountCodeId: scholarships.discountCodeId,
          status: scholarships.status,
        })
        .from(scholarships)
        .where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!existing) return { ok: false as const, code: "not_found" as const, error: "Scholarship not found" };
      if (held && existing.eventId !== held.eventId) return SCHOLARSHIP_MOVED;
      if (status === "used" && existing.discountCodeId && !existing.eventId && existing.year === null) {
        return {
          ok: false as const,
          code: "conflict" as const,
          error: "Scholarship has no event or legacy year scope",
        };
      }

      try {
        assertValidScholarshipTransition(existing.status as ScholarshipStatus, status);
      } catch (err) {
        return {
          ok: false as const,
          code: "conflict" as const,
          error: err instanceof Error ? err.message : "Invalid status transition",
        };
      }

      // "used" requires a succeeded payment (same precondition as the portal's
      // markScholarshipUsed flow).
      if (status === "used") {
        const paid = await hasSucceededPayment(tx, existing.userId, orgId);
        if (!paid) return { ok: false as const, code: "conflict" as const, error: NO_SUCCEEDED_PAYMENT_MESSAGE };
      }

      const usedAt = status === "used" ? new Date().toISOString() : null;
      const [row] = await tx
        .update(scholarships)
        .set({ status, usedAt })
        .where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)))
        .returning();
      if (!row) return { ok: false as const, code: "not_found" as const, error: "Scholarship not found" };

      // Same transaction as the status write, so a failure rolls both back.
      if (existing.discountCodeId) {
        if (status === "used") {
          await syncDiscountCodeUsage(
            existing.discountCodeId,
            existing.userId,
            existing.year,
            orgId,
            tx,
            existing.eventId,
          );
        } else if (status === "expired") {
          await deactivateDiscountCode(existing.discountCodeId, orgId, tx);
        } else if (status === "assigned") {
          await reactivateDiscountCode(existing.discountCodeId, orgId, tx);
          after.reactivated = { discountCodeId: existing.discountCodeId, eventId: existing.eventId };
        }
      }
      return { ok: true as const, value: row };
    });
    if (result.ok && after.reactivated) {
      await syncReactivatedDiscountCode(after.reactivated.discountCodeId, orgId, after.reactivated.eventId);
    }
    return result;
  } catch (err) {
    if (err instanceof EventReadOnlyError) throw err;
    logError(err, { action: "scholarships/update-status", extra: { orgId, scholarshipId, status } });
    return { ok: false, code: "internal", error: "Failed to update scholarship" };
  }
}

/**
 * Delete a scholarship, deactivating its discount code first. Its event is held FOR SHARE, then the
 * row is locked (lockScholarshipEvent): an archived event's scholarship is refused
 * (EventReadOnlyError, ADR-132) and an archive in flight waits for this delete.
 */
export async function deleteScholarship(input: {
  db: Db;
  orgId: string;
  scholarshipId: string;
}): Promise<Result<{ id: string }>> {
  const { db, orgId, scholarshipId } = input;
  try {
    const found = await db.transaction(async (tx) => {
      const held = await lockScholarshipEvent(tx, orgId, scholarshipId);
      if (!held) return false;
      const [existing] = await tx
        .select({ id: scholarships.id, eventId: scholarships.eventId, discountCodeId: scholarships.discountCodeId })
        .from(scholarships)
        .where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)))
        .for("update")
        .limit(1);
      if (!existing) return false;
      if (existing.eventId !== held.eventId) return "moved";

      // Deactivate before deleting so a live code never outlives its row.
      if (existing.discountCodeId) await deactivateDiscountCode(existing.discountCodeId, orgId, tx);

      await tx.delete(scholarships).where(and(eq(scholarships.id, scholarshipId), eq(scholarships.orgId, orgId)));
      return true;
    });
    if (found === "moved") return SCHOLARSHIP_MOVED;
    if (!found) return { ok: false, code: "not_found", error: "Scholarship not found" };
    return { ok: true, value: { id: scholarshipId } };
  } catch (err) {
    if (err instanceof EventReadOnlyError) throw err;
    logError(err, { action: "scholarships/delete", extra: { orgId, scholarshipId } });
    return { ok: false, code: "internal", error: "Failed to delete scholarship" };
  }
}
