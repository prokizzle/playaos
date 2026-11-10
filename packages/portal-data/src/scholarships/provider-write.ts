import { isEventFeatureEnabled } from "@playa-os/casl/features";
import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  discountCodeEvents,
  discountCodes,
  discountsApplied,
  eventParticipations,
  events,
  organizations,
  profiles,
  scholarships,
} from "@playa-os/db/schema";
import { isUniqueViolation } from "@playa-os/portal-infra/db/errors";
import { ConflictError, EventReadOnlyError, ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { enqueue } from "@playa-os/queue";
import { and, eq, notExists, sql } from "drizzle-orm";

import { assertValidScholarshipTransition, type ScholarshipStatus } from "../contracts/scholarship-status";
import { GivebutterApiError, GivebutterClient } from "../givebutter/client";
import { getGivebutterSecrets } from "../givebutter/credentials";
import { assertEventWritable } from "../org/event-writable";
import { hasSucceededPayment, NO_SUCCEEDED_PAYMENT_MESSAGE } from "../payments/succeeded-payments";
import { resolveScholarshipTierMapping } from "./tier-mapping";
import type { CreateScholarshipInput } from "./write";
import { lockScholarshipWriter } from "./write-locks";

async function provider(orgId: string) {
  const secrets = await getGivebutterSecrets(orgId);
  if (!secrets?.apiKey) throw new ConflictError("Givebutter is not configured");
  return new GivebutterClient(secrets.apiKey);
}
/**
 * Resolved scope for a provider-managed create (ADR-132). With `eventId` the scholarship belongs to
 * that event and its Givebutter code maps to the event's Base Dues tier; without it, the year's
 * annual tier. `year` is the requested year or the event's start year, never a clock guess.
 */
export interface ProviderScholarshipScope {
  year: number;
  eventId?: string;
}

/**
 * An event scholarship needs a published event with dues enabled (the `DuesPayments` capability,
 * as `createScholarship` enforces) that the member takes part in (the participation FK).
 */
async function assertEventScholarshipTarget(orgId: string, eventId: string, userId: string) {
  const [event, org, participation] = await Promise.all([
    dbAdmin.query.events.findFirst({
      where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
      columns: { status: true, preset: true, featureOverrides: true },
    }),
    dbAdmin.query.organizations.findFirst({
      where: eq(organizations.id, orgId),
      columns: { preset: true, features: true },
    }),
    dbAdmin.query.eventParticipations.findFirst({
      where: and(
        eq(eventParticipations.orgId, orgId),
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.profileId, userId),
      ),
      columns: { profileId: true },
    }),
  ]);
  if (!event) throw new NotFoundError("Event");
  // Fast-fail before any Givebutter call; the insert transaction re-checks under lock (ADR-132).
  if (event.status === "archived") throw new EventReadOnlyError(eventId);
  if (event.status !== "published") throw new ConflictError("Scholarships can only be created for published events");
  if (
    !isEventFeatureEnabled({
      orgFeatures: org?.features as Record<string, unknown> | null,
      orgPreset: org?.preset,
      eventPreset: event.preset,
      eventOverrides: event.featureOverrides,
      feature: "DuesPayments",
    })
  )
    throw new ForbiddenError("Dues and payments are disabled for this event");
  if (!participation) throw new ConflictError("Member is not a participant of this event");
}

/**
 * WAF provider-backed scholarships keep provider code identity across status changes. The caller
 * resolves the scope (ADR-132), so a year that maps to one event writes an event scholarship
 * (`event_id` set, no year) and a year with no event writes the annual one. No active-year default.
 */
export async function createProviderScholarship(
  orgId: string,
  scope: ProviderScholarshipScope,
  data: CreateScholarshipInput,
) {
  const { year } = scope;
  const eventId = scope.eventId ?? null;
  const member = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, data.userId)),
    columns: { id: true },
  });
  if (!member) throw new NotFoundError("Member");
  if (eventId) await assertEventScholarshipTarget(orgId, eventId, data.userId);
  const mapping = await resolveScholarshipTierMapping(orgId, eventId ? { eventId } : { year });
  if (
    !mapping?.itemId ||
    !/^\d+$/.test(mapping.itemId) ||
    !Number.isSafeInteger(Number(mapping.itemId)) ||
    Number(mapping.itemId) <= 0
  )
    throw new ConflictError("Base Dues provider item is not configured. Select the exact campaign item first.");
  const client = await provider(orgId);
  const campaigns = await client.getCampaigns();
  const campaign = campaigns.data.find((row) => String(row.id) === mapping.campaignId);
  if (!campaign || !(campaign.is_active === true || campaign.status === "active"))
    throw new ConflictError("Base Dues campaign is missing or inactive");
  const code = data.promoCode.trim().toUpperCase();
  let created: { id: string; active: boolean; used: number };
  try {
    created = await client.createDiscountCode(mapping.campaignId, {
      code,
      type: "fixed",
      amount: data.discountAmount,
      uses: 1,
      items: [Number(mapping.itemId)],
      all_items: false,
      active: true,
    });
  } catch (error) {
    if (error instanceof GivebutterApiError && error.statusCode === 422)
      throw new ConflictError(`Provider rejected promo code "${code}"; check whether it already exists`);
    throw error;
  }
  try {
    return await dbAdmin.transaction(async (tx) => {
      // ADR-132 lock order: org and member profile KEY SHARE, the event SHARE held to commit, then
      // the inserts. An archive after the pre-check is refused here and the provider code cleaned up.
      await lockScholarshipWriter(tx, orgId, data.userId);
      await assertEventWritable(tx, orgId, eventId);
      const [discount] = await tx
        .insert(discountCodes)
        .values({
          orgId,
          code,
          description: "Scholarship discount",
          discountType: "fixed",
          discountValue: String(data.discountAmount),
          appliesTo: ["base_dues"],
          maxUses: 1,
          currentUses: created.used,
          isActive: created.active,
          year: eventId ? null : year,
          givebutterDiscountCodeId: created.id,
          givebutterCampaignId: mapping.campaignId,
        })
        .returning({ id: discountCodes.id });
      if (!discount) throw new Error("Discount insert returned no row");
      if (eventId) await tx.insert(discountCodeEvents).values({ orgId, discountCodeId: discount.id, eventId });
      const [row] = await tx
        .insert(scholarships)
        .values({
          orgId,
          userId: data.userId,
          promoCode: code,
          discountAmount: String(data.discountAmount),
          discountCodeId: discount.id,
          reason: data.reason ?? null,
          year: eventId ? null : year,
          eventId,
          status: "assigned",
        })
        .returning();
      if (!row) throw new Error("Scholarship insert returned no row");
      return row;
    });
  } catch (error) {
    await deleteOrQueueCleanup(
      client,
      orgId,
      { campaignId: mapping.campaignId, codeId: created.id },
      "scholarships.providerCreate.cleanup",
      eventId,
    );
    if (isUniqueViolation(error)) throw new ConflictError("Scholarship or promo code already exists");
    throw error;
  }
}
export async function updateProviderScholarshipStatus(orgId: string, id: string, status: ScholarshipStatus) {
  const client = await provider(orgId);
  // Provider calls run before the row lock so a slow Givebutter response never holds a
  // FOR UPDATE lock and a pooled connection; the locked re-read rejects concurrent changes.
  const { row: seen, code } = await readLinkedScholarship(orgId, id);
  // Expiring or reactivating an archived event's scholarship is an admin edit (ADR-132). "used"
  // records a payment that already succeeded, the refund-reconciliation rule, so it stays writable.
  const refusesArchived = status !== "used";
  // Pre-check, so Givebutter is never changed for a refused write; re-checked under lock below.
  if (refusesArchived) await assertEventWritable(dbAdmin, orgId, seen.eventId);
  try {
    assertValidScholarshipTransition(seen.status, status);
  } catch (error) {
    throw new ConflictError(error instanceof Error ? error.message : "Invalid scholarship transition");
  }
  if (!code?.givebutterCampaignId || !code.givebutterDiscountCodeId)
    throw new ConflictError("No Givebutter code linked to this scholarship");
  const remote = { campaignId: code.givebutterCampaignId, codeId: code.givebutterDiscountCodeId };
  let state = await client.getDiscountCode(remote.campaignId, remote.codeId);
  let priorActive: boolean | undefined;
  if (status === "used") {
    if (state.used < 1) throw new ConflictError("Givebutter code has not been redeemed yet");
  } else {
    priorActive = state.active;
    state = await client.updateDiscountCode(remote.campaignId, remote.codeId, status === "assigned");
  }
  try {
    return await dbAdmin.transaction(async (tx) => {
      // Event before row (lockScholarshipEvent's order): a refund holds the event FOR UPDATE and
      // then resets the scholarship. lockUnchanged refuses the row if its event moved since `seen`.
      if (refusesArchived) await assertEventWritable(tx, orgId, seen.eventId);
      const row = await lockUnchanged(tx, orgId, id, seen);
      if (status === "used" && !(await hasSucceededPayment(tx, row.userId, orgId)))
        throw new ConflictError(NO_SUCCEEDED_PAYMENT_MESSAGE);
      await tx
        .update(discountCodes)
        .set({ isActive: state.active, currentUses: state.used, updatedAt: new Date().toISOString() })
        .where(and(eq(discountCodes.orgId, orgId), eq(discountCodes.id, code.id)));
      const [updated] = await tx
        .update(scholarships)
        .set({ status, usedAt: status === "used" ? new Date().toISOString() : null })
        .where(and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)))
        .returning();
      if (!updated) throw new NotFoundError("Scholarship");
      if (status === "used")
        await tx
          .insert(discountsApplied)
          .values({ orgId, userId: row.userId, year: row.year, eventId: row.eventId, discountCodeId: code.id })
          .onConflictDoNothing();
      return updated;
    });
  } catch (error) {
    const active =
      priorActive === undefined
        ? undefined
        : await compensationActive(orgId, id, error, { fallback: priorActive, seen });
    if (active !== undefined)
      await restoreProviderActive(client, remote, active, {
        action: "scholarships.providerStatus.rollback",
        orgId,
        id,
      });
    throw error;
  }
}

/**
 * Deactivate at Givebutter, delete the local scholarship and discount code rows, then delete (or
 * queue cleanup of) the provider code.
 */
export async function deleteProviderScholarship(orgId: string, id: string) {
  const client = await provider(orgId);
  const { row: seen, code } = await readLinkedScholarship(orgId, id);
  // Pre-check before deactivating at Givebutter (ADR-132); re-checked under the row lock below.
  await assertEventWritable(dbAdmin, orgId, seen.eventId);
  const remote =
    code?.givebutterCampaignId && code.givebutterDiscountCodeId
      ? { campaignId: code.givebutterCampaignId, codeId: code.givebutterDiscountCodeId }
      : null;
  if (remote) await client.updateDiscountCode(remote.campaignId, remote.codeId, false);
  try {
    await dbAdmin.transaction(async (tx) => {
      // Event before row, as in the status change above.
      await assertEventWritable(tx, orgId, seen.eventId);
      await lockUnchanged(tx, orgId, id, seen);
      await tx.delete(scholarships).where(and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)));
      if (!code) return;
      // `discount_codes.code` is globally unique, so a leftover row would block re-issuing the same
      // promo code. The provider code is already inactive and any cleanup job carries its own ids,
      // so the local row is not needed. A redeemed code is still referenced by `discounts_applied`
      // (FK, no ON DELETE) and stays as an unlinked, inactive record of that redemption.
      const removed = await tx
        .delete(discountCodes)
        .where(
          and(
            eq(discountCodes.orgId, orgId),
            eq(discountCodes.id, code.id),
            notExists(
              tx
                .select({ one: sql`1` })
                .from(discountsApplied)
                .where(eq(discountsApplied.discountCodeId, discountCodes.id)),
            ),
          ),
        )
        .returning({ id: discountCodes.id });
      if (removed.length === 0)
        await tx
          .update(discountCodes)
          .set({
            isActive: false,
            givebutterDiscountCodeId: null,
            givebutterCampaignId: null,
            updatedAt: new Date().toISOString(),
          })
          .where(and(eq(discountCodes.orgId, orgId), eq(discountCodes.id, code.id)));
    });
  } catch (error) {
    // The scholarship still exists locally: put the provider code back to match its status.
    const active = remote
      ? await compensationActive(orgId, id, error, { fallback: seen.status === "assigned", seen })
      : undefined;
    if (remote && active !== undefined)
      await restoreProviderActive(client, remote, active, {
        action: "scholarships.providerDelete.rollback",
        orgId,
        id,
      });
    throw error;
  }
  if (remote) await deleteOrQueueCleanup(client, orgId, remote, "scholarships.providerDelete.cleanup", seen.eventId);
  return { id, deleted: true as const };
}

interface ProviderCode {
  campaignId: string;
  codeId: string;
}

/** The locked re-read found the scholarship in a different state than the unlocked read the provider call used. */
class ScholarshipChangedError extends ConflictError {
  constructor(readonly currentStatus: ScholarshipStatus) {
    super("Scholarship changed while Givebutter was being updated; reload and retry");
  }
}

async function readLinkedScholarship(orgId: string, id: string) {
  const row = await dbAdmin.query.scholarships.findFirst({
    where: and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)),
  });
  if (!row) throw new NotFoundError("Scholarship");
  const code = row.discountCodeId
    ? await dbAdmin.query.discountCodes.findFirst({
        where: and(eq(discountCodes.orgId, orgId), eq(discountCodes.id, row.discountCodeId)),
      })
    : null;
  return { row, code };
}

/** What a write read before its provider call, and re-checks before writing. */
interface ScholarshipSnapshot {
  status: ScholarshipStatus;
  discountCodeId: string | null;
  eventId: string | null;
}

function sameSnapshot(row: ScholarshipSnapshot, seen: ScholarshipSnapshot) {
  return row.status === seen.status && row.discountCodeId === seen.discountCodeId && row.eventId === seen.eventId;
}

async function lockUnchanged(tx: Tx, orgId: string, id: string, seen: ScholarshipSnapshot) {
  const [row] = await tx
    .select()
    .from(scholarships)
    .where(and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)))
    .for("update")
    .limit(1);
  if (!row) throw new NotFoundError("Scholarship");
  if (!sameSnapshot(row, seen)) throw new ScholarshipChangedError(row.status);
  return row;
}

/**
 * The provider active state a failed write restores, or undefined to leave the code alone.
 *
 * - The row is gone (NotFoundError): nothing local to match.
 * - The locked re-read saw a newer status (ScholarshipChangedError): match that status.
 * - The event check refused before the row lock (EventReadOnlyError): the unlocked read the
 *   provider call used may be stale, since another write could commit before the archive did.
 *   Re-read the row now, after this transaction rolled back. If it still matches `seen`, keep
 *   `fallback`: an assigned row's code can be inactive at Givebutter, so its status alone does not
 *   say what to restore. Only a row another write changed is matched by status (#2397 review).
 * - Anything else ran after lockUnchanged confirmed the row: `fallback` is still current.
 */
async function compensationActive(
  orgId: string,
  id: string,
  error: unknown,
  restore: { fallback: boolean; seen: ScholarshipSnapshot },
): Promise<boolean | undefined> {
  if (error instanceof NotFoundError) return undefined;
  if (error instanceof ScholarshipChangedError) return error.currentStatus === "assigned";
  if (!(error instanceof EventReadOnlyError)) return restore.fallback;
  const current = await dbAdmin.query.scholarships.findFirst({
    columns: { status: true, discountCodeId: true, eventId: true },
    where: and(eq(scholarships.orgId, orgId), eq(scholarships.id, id)),
  });
  if (!current) return undefined;
  return sameSnapshot(current, restore.seen) ? restore.fallback : current.status === "assigned";
}

async function restoreProviderActive(
  client: GivebutterClient,
  remote: ProviderCode,
  active: boolean,
  context: { action: string; orgId: string; id: string },
) {
  try {
    await client.updateDiscountCode(remote.campaignId, remote.codeId, active);
  } catch (rollbackError) {
    logError(rollbackError, { action: context.action, extra: { orgId: context.orgId, id: context.id } });
  }
}

/**
 * Never throws: the caller is either already failing or has committed, so cleanup failures are logged.
 * An event code's job carries its `eventId` (playa-0i3qp.11.4.12) so the worker's logs name the event.
 */
async function deleteOrQueueCleanup(
  client: GivebutterClient,
  orgId: string,
  remote: ProviderCode,
  action: string,
  eventId: string | null,
) {
  const extra = { orgId, discountCodeId: remote.codeId, ...(eventId ? { eventId } : {}) };
  try {
    await client.deleteDiscountCode(remote.campaignId, remote.codeId);
    return;
  } catch (cleanupError) {
    logError(cleanupError, { action, extra });
  }
  try {
    await enqueue("givebutter_discount_cleanup", {
      type: "givebutter_discount_cleanup",
      orgId,
      campaignId: remote.campaignId,
      discountCodeId: remote.codeId,
      ...(eventId ? { eventId } : {}),
      retryCount: 0,
    });
  } catch (enqueueError) {
    logError(enqueueError, { action: `${action}.enqueue`, extra });
  }
}
