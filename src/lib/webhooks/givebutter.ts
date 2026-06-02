import { assertValidPaymentStatus } from "@playa-os/portal-data/contracts";
import { assertApplicationProfileSync } from "@playa-os/portal-data/contracts/application-profile-sync";
import { notifyAdminsOfMemberChange } from "@playa-os/portal-data/notifications/logistics";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError, logInfo } from "@playa-os/portal-infra/errors/logger";
import { isQueueEnabled } from "@playa-os/portal-infra/queue/config";
import { enqueue } from "@playa-os/portal-infra/queue/producer";
import type { WebhookSideEffectsPayload } from "@playa-os/portal-infra/queue/types";
import { and, eq, ne, sql } from "drizzle-orm";

import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { getAppUrl } from "@/lib/app-url";
import { db } from "@/lib/drizzle";
import {
  addOns,
  applications,
  bikeRentals,
  discountCodes,
  discountsApplied,
  duesPayments,
  feeTiers,
  memberAddOns,
  memberDuesStatus,
  payments,
  profiles,
  scholarships,
  webhookLogs,
} from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { DonationThanksEmail } from "@/lib/email/templates/donation-thanks";
import { PaymentConfirmationEmail } from "@/lib/email/templates/payment-confirmation";
import { extractGivebutterProfileId } from "@/lib/payments/providers";

interface GivebutterLineItem {
  type: string;
  subtype?: string;
  description: string;
  price: number; // dollars (not cents)
  discount: number; // dollars (not cents)
  total: number; // dollars (not cents)
  quantity: number;
}

interface GivebutterTransaction {
  id: string;
  amount: number;
  line_items: GivebutterLineItem[];
  refunded?: boolean;
  refunded_at?: string | null;
  captured?: boolean;
  captured_at?: string | null;
  fee?: number;
  payout?: number;
  donated?: number;
  fee_covered?: boolean;
  is_recurring?: boolean;
}

export interface GivebutterPayload {
  event: string;
  data: {
    id: string;
    amount: number;
    email: string;
    first_name: string;
    last_name: string;
    payment_method: string;
    status: string;
    created_at: string;
    custom_fields?: Record<string, string>;
    transactions?: GivebutterTransaction[];
    // Query params passed through as custom data
    custom_rental_id?: string;
  };
}

export interface GivebutterTicketPayload {
  event: "ticket.created";
  data: {
    id: string;
    name: string;
    email: string;
    phone: string;
    price: number; // dollars (not cents)
    title: string;
    first_name: string;
    last_name: string;
    created_at: string;
    transaction_id: string;
    description?: string;
  };
}

function categorizeLineItem(title: string): string {
  const text = title.toLowerCase();
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  if (text.includes("donat") || text.includes("gift")) return "donation";
  if (text.includes("rv") || text.includes("amp") || text.includes("trailer")) return "rv_dues";
  return "other";
}

const TIER_DUES_SLUGS = ["base_dues", "standard_dues", "supporter_dues", "patron_dues"] as const;

/**
 * Resolve fee_tier_id for tier dues. Call within a transaction; returns
 * values to set on dues_payments.
 *
 * Preserves the original specific duesType (e.g. `base_dues`) and only
 * adds the fee_tier_id pointer when a matching tier row exists. Earlier
 * versions of this function smashed the duesType to a generic `tier_dues`
 * sentinel whenever a fee_tier matched, but the dues_summary and
 * member_dues_status views filter on the specific enum values
 * (`base_dues`, `standard_dues`, etc.) — `tier_dues` would match neither,
 * so future canonical payments would silently vanish from admin totals
 * and break auto-activation. PLA-235 caught this when the canonical-tier
 * seed made every org guaranteed to hit the fee_tier match path.
 *
 * Org scoping: the fee_tiers UNIQUE constraint includes org_id (PLA-235);
 * scope by org_id to avoid cross-tenant pointers from .limit(1).
 */
async function resolveTierDues(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  duesType: DuesType,
  year: number,
  orgId: string,
): Promise<{ duesType: DuesType; feeTierId: string | null }> {
  if (!TIER_DUES_SLUGS.includes(duesType as (typeof TIER_DUES_SLUGS)[number])) {
    return { duesType, feeTierId: null };
  }
  const slug = (duesType as string).replace(/_dues$/, "");
  const [ft] = await tx
    .select({ id: feeTiers.id })
    .from(feeTiers)
    .where(and(eq(feeTiers.name, slug), eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)))
    .limit(1);
  return { duesType, feeTierId: ft?.id ?? null };
}

type DuesType =
  | "base_dues"
  | "rv_30amp"
  | "rv_50amp"
  | "donation"
  | "other"
  | "standard_dues"
  | "supporter_dues"
  | "patron_dues"
  | "tier_dues";

/**
 * Determines the specific dues_type enum value from ticket title
 * Maps to PostgreSQL enum: 'base_dues', 'standard_dues', 'supporter_dues', 'patron_dues',
 * 'rv_30amp', 'rv_50amp', 'donation', 'other'
 */
function determineDuesType(title: string): DuesType {
  const text = title.toLowerCase();
  // Dues tiers (check specific tiers before generic "base")
  if (text.includes("patron")) return "patron_dues";
  if (text.includes("supporter")) return "supporter_dues";
  if (text.includes("standard")) return "standard_dues";
  if (text.includes("base") && text.includes("dues")) return "base_dues";
  // RV add-ons
  if (text.includes("50") && (text.includes("amp") || text.includes("rv"))) return "rv_50amp";
  if (text.includes("30") && (text.includes("amp") || text.includes("rv"))) return "rv_30amp";
  if (text.includes("rv") || text.includes("trailer")) return "rv_30amp"; // Default RV to 30amp
  // Other
  if (text.includes("donat") || text.includes("gift")) return "donation";
  return "other";
}

export async function processGivebutterTicket(payload: GivebutterTicketPayload, rawPayload: string, orgId: string) {
  // 1. Log the raw webhook OUTSIDE transaction — persists even on rollback
  const [log] = await db
    .insert(webhookLogs)
    .values({
      orgId,
      provider: "givebutter",
      eventType: payload.event,
      payload: JSON.parse(rawPayload),
      processingStatus: "pending",
    })
    .returning();

  try {
    // 2. All mutations in a single atomic transaction
    const result = await db.transaction(async (tx) => {
      // Find ATTENDEE profile by ticket email + orgId. profiles is
      // tenant-scoped (rows have an org_id column) and emails can
      // collide across orgs — without the orgId filter, this lookup
      // could attach the webhook event to a profile in another camp.
      const [attendee] = await tx
        .select({ id: profiles.id, name: profiles.name, status: profiles.status })
        .from(profiles)
        .where(and(eq(profiles.email, payload.data.email), eq(profiles.orgId, orgId)));

      if (!attendee) {
        throw new Error(`Profile not found for attendee: ${payload.data.email}`);
      }

      // Find or create payment record — ON CONFLICT returns existing row
      const [payment] = await tx
        .insert(payments)
        .values({
          orgId,
          userId: attendee.id,
          givebutterTransactionId: payload.data.transaction_id,
          amount: "0", // Will be updated by transaction.succeeded
          paymentMethod: "pending",
          paymentStatus: "pending",
          paymentDate: payload.data.created_at,
        })
        .onConflictDoUpdate({
          target: payments.givebutterTransactionId,
          set: { userId: attendee.id },
        })
        .returning({ id: payments.id });

      // Dedup dues_payment by ticket_id using FOR UPDATE SKIP LOCKED
      const category = categorizeLineItem(payload.data.title);
      const rawDuesType = determineDuesType(payload.data.title);
      // Derive year from the ticket creation timestamp, not server clock — a delayed or retried
      // webhook arriving in a new calendar year must write to the correct dues-year bucket.
      const currentYear = new Date(payload.data.created_at).getUTCFullYear();
      const { duesType, feeTierId } = await resolveTierDues(tx, rawDuesType, currentYear, orgId);

      const existingByTicketResult = await tx.execute<{ id: string }>(sql`
        SELECT id FROM dues_payments
        WHERE givebutter_ticket_id = ${payload.data.id}
        FOR UPDATE SKIP LOCKED
      `);
      const existingByTicket = [...existingByTicketResult];

      if (existingByTicket.length > 0) {
        // Already recorded by ticket_id — update attendee in case it was a placeholder
        logInfo(`Dues payment already recorded for ticket ${payload.data.id}`, {
          action: "processGivebutterTicket",
        });
        await tx.update(duesPayments).set({ userId: attendee.id }).where(eq(duesPayments.id, existingByTicket[0].id));
      } else {
        // Look for an UNLINKED placeholder: same payment_id + description but no ticket_id yet
        // FOR UPDATE SKIP LOCKED prevents concurrent ticket webhooks from claiming the same row
        const unlinkedResult = await tx.execute<{ id: string }>(sql`
          SELECT id FROM dues_payments
          WHERE payment_id = ${payment.id}
            AND description = ${payload.data.title}
            AND givebutter_ticket_id IS NULL
          ORDER BY created_at ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
        `);
        const unlinked = [...unlinkedResult];

        if (unlinked.length > 0) {
          // Claim the placeholder: set attendee, ticket_id, and quantity=1
          logInfo(`Claiming unlinked dues_payment for ticket ${payload.data.id}`, {
            action: "processGivebutterTicket",
          });
          await tx
            .update(duesPayments)
            .set({
              userId: attendee.id,
              givebutterTicketId: payload.data.id,
              quantity: 1,
            })
            .where(eq(duesPayments.id, unlinked[0].id));
        } else {
          // No placeholder exists — create a new record (ticket arrived before transaction)
          await tx.insert(duesPayments).values({
            orgId,
            paymentId: payment.id,
            userId: attendee.id,
            description: payload.data.title,
            itemType: "ticket",
            price: String(payload.data.price),
            discount: "0", // Will be updated by transaction.succeeded
            total: String(payload.data.price), // Will be updated by transaction.succeeded
            quantity: 1,
            category,
            givebutterTicketId: payload.data.id,
            duesType,
            feeTierId: feeTierId ?? undefined,
            year: currentYear,
          });
        }
      }

      // Auto-activate attendee if their base dues are now covered
      // Note: the view checks payment_status = 'succeeded', so this only fires
      // if a prior succeeded payment already covers base dues
      const [duesStatus] = await tx
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, attendee.id),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, currentYear),
          ),
        );

      if (attendee.status !== "active" && duesStatus?.hasPaidBaseDues === true) {
        await tx.update(profiles).set({ status: "active" }).where(eq(profiles.id, attendee.id));

        // Postcondition: verify application ↔ profile status sync after activation
        const [app] = await tx
          .select({ status: applications.status })
          .from(applications)
          .where(and(eq(applications.userId, attendee.id), eq(applications.year, currentYear)));

        if (app?.status) {
          assertApplicationProfileSync(app.status, "active");
        }
      }

      return { userId: attendee.id, category };
    });

    // 3. Mark webhook as processed (after tx committed)
    await db
      .update(webhookLogs)
      .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
      .where(eq(webhookLogs.id, log.id));

    // 4. Side effects — only after everything committed
    track(result.userId, EVENTS.TICKET_CREATED, {
      ticketId: payload.data.id,
      title: payload.data.title,
    });

    return { success: true, userId: result.userId, category: result.category };
  } catch (error) {
    // Mark webhook as failed
    await db
      .update(webhookLogs)
      .set({
        processingStatus: "failed",
        errorMessage: error instanceof Error ? error.message : "Unknown error",
        processedAt: new Date().toISOString(),
      })
      .where(eq(webhookLogs.id, log.id));

    throw error;
  }
}

/**
 * Enqueue all side effects for a processed webhook payment.
 * Each recipient gets their own message so failures are independent.
 */
async function enqueueWebhookSideEffects(
  recipientId: string,
  recipientEmail: string,
  recipientName: string,
  payerAmount: number,
  paymentMethod: string,
  isDonationOnly: boolean,
  hasPaidDues: boolean,
  portalUrl: string,
  orgId: string,
): Promise<void> {
  const payload: WebhookSideEffectsPayload = {
    type: "webhook_side_effects",
    recipientId,
    recipientEmail,
    recipientName,
    payerAmount,
    paymentMethod,
    isDonationOnly,
    hasPaidDues,
    portalUrl,
    orgId,
    retryCount: 0,
  };
  await enqueue("webhook_side_effects", payload);
}

export async function processGivebutterPayment(payload: GivebutterPayload, rawPayload: string, orgId: string) {
  // Derive year from the transaction timestamp so retried/delayed webhooks write to the correct
  // dues-year bucket even when they arrive after a calendar year boundary.
  const currentYear = new Date(payload.data.created_at).getUTCFullYear();

  // 1. Log the raw webhook OUTSIDE transaction
  const [log] = await db
    .insert(webhookLogs)
    .values({
      orgId,
      provider: "givebutter",
      eventType: payload.event,
      payload: JSON.parse(rawPayload),
      processingStatus: "pending",
    })
    .returning();

  try {
    // Contract: validate incoming payment status from GiveButter
    assertValidPaymentStatus(payload.data.status);

    const transaction = payload.data.transactions?.[0];

    // 2. Check for refund early — handle as separate flow
    if (transaction?.refunded === true) {
      // Check for existing payment
      const [existingPayment] = await db
        .select({ id: payments.id })
        .from(payments)
        .where(eq(payments.givebutterTransactionId, payload.data.id));

      if (existingPayment) {
        // Find payer for refund processing — scoped to orgId because
        // profiles is tenant-scoped (rows have an org_id column) and
        // emails can collide across orgs.
        const [payer] = await db
          .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
          .from(profiles)
          .where(and(eq(profiles.email, payload.data.email), eq(profiles.orgId, orgId)));

        if (!payer) throw new Error(`Profile not found for payer: ${payload.data.email}`);

        return processRefund(log.id, existingPayment.id, payer, transaction, orgId);
      }

      // No existing payment — resolve payer first, then create refunded record.
      // Same orgId scope reasoning as above.
      const [payer] = await db
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.email, payload.data.email), eq(profiles.orgId, orgId)));

      await db.insert(payments).values({
        orgId,
        userId: payer?.id,
        givebutterTransactionId: payload.data.id,
        amount: String(payload.data.amount),
        paymentMethod: payload.data.payment_method,
        paymentStatus: "refunded",
        paymentDate: payload.data.created_at,
        refundedAt: transaction.refunded_at || new Date().toISOString(),
        rawWebhookData: payload.data,
      });

      await db
        .update(webhookLogs)
        .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
        .where(eq(webhookLogs.id, log.id));

      return { success: true, userId: payer?.id ?? null, refund: true };
    }

    // 3. Normal payment — all mutations in one atomic transaction
    const result = await db.transaction(async (tx) => {
      // Prefer direct profileId from playaos_member (SDK-initiated flow) over email lookup.
      // Both are scoped to orgId; the direct ID path skips email collision risk.
      // Treat empty string as absent — custom_fields values can be empty strings.
      const sdkProfileId = extractGivebutterProfileId(payload) || null;

      const [payer] = sdkProfileId
        ? await tx
            .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
            .from(profiles)
            .where(and(eq(profiles.id, sdkProfileId), eq(profiles.orgId, orgId)))
        : await tx
            .select({ id: profiles.id, name: profiles.name, email: profiles.email, status: profiles.status })
            .from(profiles)
            .where(and(eq(profiles.email, payload.data.email), eq(profiles.orgId, orgId)));

      if (!payer) {
        throw new Error(`Profile not found for payer: ${sdkProfileId || payload.data.email}`);
      }

      // Upsert payment record — ON CONFLICT updates with full details
      const [payment] = await tx
        .insert(payments)
        .values({
          orgId,
          userId: payer.id,
          givebutterTransactionId: payload.data.id,
          amount: String(payload.data.amount),
          paymentMethod: payload.data.payment_method,
          paymentStatus: payload.data.status,
          paymentDate: payload.data.created_at,
          rawWebhookData: payload.data,
        })
        .onConflictDoUpdate({
          target: payments.givebutterTransactionId,
          set: {
            userId: payer.id,
            amount: String(payload.data.amount),
            paymentMethod: payload.data.payment_method,
            paymentStatus: payload.data.status,
            paymentDate: payload.data.created_at,
            rawWebhookData: payload.data,
          },
        })
        .returning({ id: payments.id });

      // Record/update line items in dues_payments
      const lineItems = transaction?.line_items ?? [];

      for (const item of lineItems) {
        // Find ALL existing dues_payments for this payment + description
        const existingDues = await tx
          .select({ id: duesPayments.id })
          .from(duesPayments)
          .where(and(eq(duesPayments.paymentId, payment.id), eq(duesPayments.description, item.description)));

        if (existingDues.length > 0) {
          // Update pricing on all found records
          for (const record of existingDues) {
            await tx
              .update(duesPayments)
              .set({
                price: String(item.price),
                discount: String(item.discount),
                total: String(item.total),
              })
              .where(eq(duesPayments.id, record.id));
          }
        } else {
          // No records yet — create ONE placeholder (qty = item.quantity, no ticket_id)
          const itemDuesType = determineDuesType(item.description);
          const { duesType: resolvedDuesType, feeTierId: resolvedFeeTierId } = await resolveTierDues(
            tx,
            itemDuesType,
            currentYear,
            orgId,
          );
          await tx.insert(duesPayments).values({
            orgId,
            paymentId: payment.id,
            userId: payer.id,
            description: item.description,
            itemType: item.subtype || item.type,
            price: String(item.price),
            discount: String(item.discount),
            total: String(item.total),
            quantity: item.quantity,
            category: categorizeLineItem(item.description),
            duesType: resolvedDuesType,
            feeTierId: resolvedFeeTierId ?? undefined,
            year: currentYear,
          });
        }
      }

      // Add-on purchase verification — match line items against add_ons.external_ref
      // for add-ons configured with purchase_method = 'givebutter'.
      const externalRefs = new Set(lineItems.map((item) => item.description));

      if (externalRefs.size > 0 && transaction) {
        const purchaseTimestamp = transaction.captured_at ?? payload.data.created_at;
        const matchedAddOns = await tx
          .select({ id: addOns.id, externalRef: addOns.externalRef })
          .from(addOns)
          .where(
            and(
              eq(addOns.orgId, orgId),
              eq(addOns.year, currentYear),
              eq(addOns.purchaseMethod, "givebutter"),
              eq(addOns.isActive, true),
            ),
          );

        for (const addOn of matchedAddOns) {
          if (addOn.externalRef && externalRefs.has(addOn.externalRef)) {
            await tx
              .insert(memberAddOns)
              .values({
                orgId,
                memberId: payer.id,
                addOnId: addOn.id,
                status: "purchased",
                purchasedAt: purchaseTimestamp,
                externalTransactionRef: transaction.id,
                source: "webhook",
                year: currentYear,
              })
              .onConflictDoUpdate({
                target: [memberAddOns.memberId, memberAddOns.addOnId, memberAddOns.year],
                set: {
                  status: "purchased",
                  purchasedAt: purchaseTimestamp,
                  externalTransactionRef: transaction.id,
                  refundedAt: null,
                  updatedAt: new Date().toISOString(),
                },
              });
          }
        }
      }

      // Backfill paid_by_user_id on dues_payments where attendee differs from payer
      await tx
        .update(duesPayments)
        .set({ paidByUserId: payer.id })
        .where(and(eq(duesPayments.paymentId, payment.id), ne(duesPayments.userId, payer.id)));

      // Auto-mark scholarship as used if a discount was applied
      const totalDiscount = lineItems.reduce((sum, item) => sum + (item.discount || 0), 0);
      if (totalDiscount > 0) {
        const [scholarship] = await tx
          .select({ id: scholarships.id, discountCodeId: scholarships.discountCodeId })
          .from(scholarships)
          .where(
            and(
              eq(scholarships.userId, payer.id),
              eq(scholarships.year, currentYear),
              eq(scholarships.status, "assigned"),
            ),
          );

        if (scholarship) {
          await tx
            .update(scholarships)
            .set({ status: "used", usedAt: new Date().toISOString() })
            .where(eq(scholarships.id, scholarship.id));

          // Sync the linked discount_code within the same transaction
          if (scholarship.discountCodeId) {
            // Deactivate code
            await tx
              .update(discountCodes)
              .set({ isActive: false })
              .where(eq(discountCodes.id, scholarship.discountCodeId));

            // Increment usage
            await tx.execute(sql`
              UPDATE discount_codes
              SET current_uses = current_uses + 1
              WHERE id = ${scholarship.discountCodeId}
            `);

            // Upsert discounts_applied — ON CONFLICT ensures idempotency
            await tx
              .insert(discountsApplied)
              .values({
                orgId,
                userId: payer.id,
                year: currentYear,
                discountCodeId: scholarship.discountCodeId,
                appliedAt: new Date().toISOString(),
              })
              .onConflictDoNothing();
          }
        }
      }

      // Check if this is a bike rental deposit payment
      const rentalId = payload.data.custom_rental_id || payload.data.custom_fields?.rental_id;
      if (rentalId) {
        await tx
          .update(bikeRentals)
          .set({
            status: "reserved",
            depositPaid: true,
            paymentTransactionId: payload.data.id,
            updatedAt: new Date().toISOString(),
          })
          .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.status, "pending_payment")));
      }

      // Collect recipient IDs for post-tx side effects
      const allDuesPaymentRows = await tx
        .select({ userId: duesPayments.userId })
        .from(duesPayments)
        .where(eq(duesPayments.paymentId, payment.id));

      const recipientIds = [...new Set(allDuesPaymentRows.map((d) => d.userId).filter(Boolean))] as string[];
      if (!recipientIds.includes(payer.id)) {
        recipientIds.push(payer.id);
      }

      // Auto-activate all recipients whose base dues are now covered
      // (view reflects our tx's uncommitted payment_status update)
      const activatedIds: string[] = [];
      for (const recipientId of recipientIds) {
        const [recipientProfile] = await tx
          .select({ id: profiles.id, status: profiles.status })
          .from(profiles)
          .where(eq(profiles.id, recipientId));

        if (!recipientProfile) continue;

        const [duesStatus] = await tx
          .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
          .from(memberDuesStatus)
          .where(
            and(
              eq(memberDuesStatus.userId, recipientId),
              eq(memberDuesStatus.orgId, orgId),
              eq(memberDuesStatus.year, currentYear),
            ),
          );

        if (recipientProfile.status !== "active" && duesStatus?.hasPaidBaseDues === true) {
          await tx.update(profiles).set({ status: "active" }).where(eq(profiles.id, recipientId));

          // Postcondition: verify application ↔ profile status sync after activation
          const [app] = await tx
            .select({ status: applications.status })
            .from(applications)
            .where(and(eq(applications.userId, recipientId), eq(applications.year, currentYear)));

          if (app?.status) {
            assertApplicationProfileSync(app.status, "active");
          }

          activatedIds.push(recipientId);
        }
      }

      return {
        payerId: payer.id,
        paymentId: payment.id,
        recipientIds,
        activatedIds,
        lineItems,
      };
    });

    // 4. Mark webhook as processed (after tx committed)
    await db
      .update(webhookLogs)
      .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
      .where(eq(webhookLogs.id, log.id));

    // 5. Side effects — only after transaction committed
    if (isQueueEnabled("webhook_side_effects")) {
      // Queue path — enqueue each recipient as an independent message
      try {
        const isDonationOnly =
          result.lineItems.length > 0 &&
          result.lineItems.every((item) => categorizeLineItem(item.description) === "donation");
        const portalUrl = `${getAppUrl()}/member/dashboard`;

        for (const recipientId of result.recipientIds) {
          try {
            // Fetch profile data for enqueue (same queries as direct path)
            const [recipientProfile] = await db
              .select({ id: profiles.id, name: profiles.name, email: profiles.email })
              .from(profiles)
              .where(eq(profiles.id, recipientId));

            if (!recipientProfile) continue;

            // Sync contact to Resend (fire-and-forget, same as direct path)
            identifyFromDb(recipientId);

            const [duesStatus] = await db
              .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
              .from(memberDuesStatus)
              .where(
                and(
                  eq(memberDuesStatus.userId, recipientId),
                  eq(memberDuesStatus.orgId, orgId),
                  eq(memberDuesStatus.year, currentYear),
                ),
              );

            const hasPaidDues = duesStatus?.hasPaidBaseDues === true;

            await enqueueWebhookSideEffects(
              recipientProfile.id,
              recipientProfile.email,
              recipientProfile.name ?? "",
              payload.data.amount,
              payload.data.payment_method,
              isDonationOnly,
              hasPaidDues,
              portalUrl,
              orgId,
            );
          } catch (sideEffectError) {
            logError(sideEffectError, { action: "processGivebutterPayment.enqueue", extra: { recipientId } });
          }
        }

        track(result.payerId, EVENTS.PAYMENT_RECEIVED, {
          amount: payload.data.amount,
          method: payload.data.payment_method,
        });
      } catch (sideEffectError) {
        logError(sideEffectError, { action: "processGivebutterPayment.enqueue" });
      }
    } else {
      // Direct path — existing side effects code unchanged
      // Wrapped in try/catch so individual failures don't crash the webhook response
      try {
        const isDonationOnly =
          result.lineItems.length > 0 &&
          result.lineItems.every((item) => categorizeLineItem(item.description) === "donation");

        for (const recipientId of result.recipientIds) {
          try {
            // Fetch profile data for email (read-only, after tx)
            const [recipientProfile] = await db
              .select({ id: profiles.id, name: profiles.name, email: profiles.email })
              .from(profiles)
              .where(eq(profiles.id, recipientId));

            if (!recipientProfile) continue;

            const [duesStatus] = await db
              .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
              .from(memberDuesStatus)
              .where(
                and(
                  eq(memberDuesStatus.userId, recipientId),
                  eq(memberDuesStatus.orgId, orgId),
                  eq(memberDuesStatus.year, currentYear),
                ),
              );

            const hasPaidDues = duesStatus?.hasPaidBaseDues === true;
            const firstName = recipientProfile.name?.split(" ")[0] || "there";
            const portalUrl = `${getAppUrl()}/member/dashboard`;

            // Sync contact to Resend
            identifyFromDb(recipientId);

            if (isDonationOnly) {
              const formattedAmount = payload.data.amount.toLocaleString("en-US", {
                style: "currency",
                currency: "USD",
              });
              const { subject, baseContent, templateContent } = await getEmailSendProps(
                "donation_thanks",
                { firstName, amount: formattedAmount },
                {
                  defaultSubject: `Thank you for your donation! - ${(await import("@playa-os/portal-data/config/camp")).getCampBranding().name}`,
                },
              );
              await sendEmail({
                to: recipientProfile.email,
                subject,
                react: DonationThanksEmail({
                  firstName,
                  amount: payload.data.amount,
                  content: templateContent,
                  baseContent,
                }),
                memberId: recipientProfile.id,
                emailType: "donation_thanks",
                orgId,
              });
            } else {
              const templateId = hasPaidDues ? "payment_confirmation_full" : "payment_confirmation_partial";
              const formattedAmount = payload.data.amount.toLocaleString("en-US", {
                style: "currency",
                currency: "USD",
              });
              const { subject, baseContent, templateContent } = await getEmailSendProps(
                templateId,
                { firstName, amount: formattedAmount, portalUrl },
                {
                  defaultSubject: hasPaidDues
                    ? `🎉 You're on the roster! - ${(await import("@playa-os/portal-data/config/camp")).getCampBranding().name}`
                    : `Payment received - ${(await import("@playa-os/portal-data/config/camp")).getCampBranding().name}`,
                },
              );
              await sendEmail({
                to: recipientProfile.email,
                subject,
                react: PaymentConfirmationEmail({
                  firstName,
                  amount: payload.data.amount,
                  isFullyPaid: hasPaidDues,
                  portalUrl,
                  content: templateContent,
                  baseContent,
                }),
                memberId: recipientProfile.id,
                emailType: "payment_confirmation",
                orgId,
              });
            }

            sendPush({
              userIds: [recipientProfile.id],
              title: "Payment Received",
              body: hasPaidDues ? "You're on the roster!" : `Payment of $${payload.data.amount} received`,
              category: "payment_confirmation",
              data: { type: "payment", amount: String(payload.data.amount), paymentUrl: portalUrl },
            }).catch(pushNoop);
          } catch (sideEffectError) {
            logError(sideEffectError, { action: "processGivebutterPayment.sideEffects", extra: { recipientId } });
          }
        }

        track(result.payerId, EVENTS.PAYMENT_RECEIVED, {
          amount: payload.data.amount,
          method: payload.data.payment_method,
        });
      } catch (sideEffectError) {
        logError(sideEffectError, { action: "processGivebutterPayment.sideEffects" });
      }
    }

    return { success: true, userId: result.payerId };
  } catch (error) {
    // Mark webhook as failed
    await db
      .update(webhookLogs)
      .set({
        processingStatus: "failed",
        errorMessage: error instanceof Error ? error.message : "Unknown error",
        processedAt: new Date().toISOString(),
      })
      .where(eq(webhookLogs.id, log.id));

    throw error;
  }
}

/**
 * Process a Givebutter refund: update payment status, mark dues as refunded,
 * reverse bike rental deposit, reverse scholarship, deactivate member if needed,
 * and notify admins.
 */
async function processRefund(
  webhookLogId: string,
  paymentId: string,
  payer: { id: string; name: string | null; email: string; status: string | null },
  transaction: GivebutterTransaction,
  orgId: string,
) {
  // All refund mutations in one atomic transaction
  const result = await db.transaction(async (tx) => {
    // Backfill member_add_ons refund status — run before idempotency check
    // so historical refunds and webhook replays converge add-on state.
    await tx
      .update(memberAddOns)
      .set({
        status: "refunded",
        refundedAt: transaction.refunded_at || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(memberAddOns.externalTransactionRef, transaction.id),
          eq(memberAddOns.orgId, orgId),
          eq(memberAddOns.status, "purchased"),
        ),
      );

    // Idempotency: check if already refunded (with row lock)
    const paymentResult = await tx.execute<{ payment_status: string }>(sql`
      SELECT payment_status FROM payments
      WHERE id = ${paymentId}
      FOR UPDATE
    `);
    const [payment] = [...paymentResult];

    if (payment?.payment_status === "refunded") {
      logInfo(`Payment ${paymentId} already refunded, skipping`, { action: "processRefund" });
      return { skipped: true, affectedUserIds: [] as string[] };
    }

    // 1. Update payment status to refunded
    await tx
      .update(payments)
      .set({
        paymentStatus: "refunded",
        refundedAt: transaction.refunded_at || new Date().toISOString(),
      })
      .where(eq(payments.id, paymentId));

    // 2. Mark all dues_payments for this payment as refunded
    const refundedDues = await tx
      .update(duesPayments)
      .set({ refunded: true })
      .where(eq(duesPayments.paymentId, paymentId))
      .returning({ userId: duesPayments.userId, duesType: duesPayments.duesType });

    // 3. Reverse bike rental deposit if this payment was linked to a rental
    const [linkedRental] = await tx
      .select({ id: bikeRentals.id, status: bikeRentals.status })
      .from(bikeRentals)
      .where(eq(bikeRentals.paymentTransactionId, transaction.id));

    if (linkedRental && linkedRental.status === "reserved") {
      await tx
        .update(bikeRentals)
        .set({
          status: "pending_payment",
          depositPaid: false,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(bikeRentals.id, linkedRental.id));
    }

    // 4. Reverse scholarship usage if this payment had a discount.
    // Use capture year (year of original payment) so we reverse the correct camp-year scholarship,
    // not whichever year the refund arrives in. captured_at is preferred; refunded_at is a fallback
    // when the transaction object omits captured_at. Throwing when neither is present is intentional —
    // a refund without any timestamp is a malformed Givebutter payload.
    const captureTimestamp = transaction.captured_at || transaction.refunded_at;
    if (!captureTimestamp) {
      throw new Error(`Refund transaction ${transaction.id} has no captured_at or refunded_at timestamp`);
    }
    const paymentYear = new Date(captureTimestamp).getUTCFullYear();
    const [usedScholarship] = await tx
      .select({ id: scholarships.id, discountCodeId: scholarships.discountCodeId })
      .from(scholarships)
      .where(
        and(eq(scholarships.userId, payer.id), eq(scholarships.year, paymentYear), eq(scholarships.status, "used")),
      );

    if (usedScholarship) {
      await tx
        .update(scholarships)
        .set({ status: "assigned", usedAt: null })
        .where(eq(scholarships.id, usedScholarship.id));

      // Reactivate the discount code
      if (usedScholarship.discountCodeId) {
        await tx
          .update(discountCodes)
          .set({ isActive: true })
          .where(eq(discountCodes.id, usedScholarship.discountCodeId));
      }
    }

    // 5. Deactivate affected members if they no longer have paid base dues
    const affectedUserIds = [...new Set(refundedDues.map((d) => d.userId).filter(Boolean))] as string[];
    if (!affectedUserIds.includes(payer.id)) {
      affectedUserIds.push(payer.id);
    }

    for (const userId of affectedUserIds) {
      const [duesStatus] = await tx
        .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
        .from(memberDuesStatus)
        .where(
          and(
            eq(memberDuesStatus.userId, userId),
            eq(memberDuesStatus.orgId, orgId),
            eq(memberDuesStatus.year, paymentYear),
          ),
        );

      if (duesStatus?.hasPaidBaseDues === false) {
        const [profile] = await tx
          .select({ id: profiles.id, status: profiles.status })
          .from(profiles)
          .where(eq(profiles.id, userId));

        if (profile?.status === "active") {
          await tx.update(profiles).set({ status: "approved" }).where(eq(profiles.id, userId));
        }
      }
    }

    return {
      skipped: false,
      affectedUserIds,
      refundedDuesTypes: refundedDues.map((d) => d.duesType),
    };
  });

  // Side effects — after transaction committed
  if (!result.skipped) {
    for (const userId of result.affectedUserIds) {
      identifyFromDb(userId);
    }

    const payerName = payer.name || payer.email;
    notifyAdminsOfMemberChange({
      memberName: payerName,
      memberId: payer.id,
      orgId,
      changeType: "Payment Refund",
      changeDetails: [
        `Transaction ${transaction.id} was refunded`,
        `Amount: $${transaction.amount}`,
        `Affected dues types: ${(result.refundedDuesTypes ?? []).join(", ") || "none"}`,
      ],
    });
  }

  // Mark webhook as processed
  await db
    .update(webhookLogs)
    .set({ processingStatus: "processed", processedAt: new Date().toISOString() })
    .where(eq(webhookLogs.id, webhookLogId));

  return { success: true, userId: payer.id, refund: true, skipped: result.skipped ?? false };
}
