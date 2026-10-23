import { EVENTS, identifyFromDb, track } from "@/lib/analytics";
import { getAppUrl } from "@/lib/app-url";
import { assertValidPaymentStatus } from "@/lib/contracts";
import { DonationThanksEmail } from "@/lib/email/templates/donation-thanks";
import { PaymentConfirmationEmail } from "@/lib/email/templates/payment-confirmation";
import { GivebutterApiError } from "@/lib/givebutter/errors";
import { pushNoop } from "@/lib/notifications/push";
import { activateIfPaid } from "@/lib/payments/activate-if-paid";
import { getMemberDuesStatus } from "@/lib/payments/member-dues-status";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import type { GivebutterPayload } from "@/lib/webhooks/givebutter";
import {
  buildPaymentUpsertInput,
  collectNeedsPaidByBackfillIds,
  collectRecipientIds,
  computeTotalDiscount,
  isDonationOnlyLineItems,
  shouldSkipLineItem,
} from "@/lib/webhooks/givebutter.selectors";
import type { Json, Tables } from "@/types/database";

import { applyRefundToPayment, type RefundPayer } from "./apply-refund";
import { beginGivebutterWebhookLog, getGivebutterActivityId, parseGivebutterRawPayload } from "./helpers";
import { categorizeGivebutterLineItem, determineGivebutterDuesType } from "./line-items";
import type { ProcessorDeps, ProcessorResult } from "./types";

type GivebutterTransaction = NonNullable<GivebutterPayload["data"]["transactions"]>[number];

/** Payment statuses that must never be demoted back to "pending" by a stale replay. */
const TERMINAL_PAYMENT_STATUSES = ["succeeded", "refunded"] as const;

type ResolvedPayer = Pick<Tables<"profiles">, "id" | "name" | "email" | "status">;

/**
 * Resolve the member behind a Givebutter payment.
 *
 * Givebutter reports the donor's Givebutter-account email, which can drift from
 * the member's profile email — e.g. the member edits their profile email after
 * an ACH checkout but before that delayed transaction settles. On the settlement
 * replay the email no longer matches any profile, so an email-only lookup would
 * throw on every reconciliation pass and the payment would stay stuck "pending"
 * (WAFFLES-ADMIN-84).
 *
 * When a local `payments` row already exists for this transaction we captured the
 * payer's `user_id` at checkout; trust it as a fallback so the payment can still
 * settle. Returns null only when neither the email nor an existing payment row
 * identifies a member.
 */
const resolvePaymentPayer = async (
  deps: ProcessorDeps,
  payload: GivebutterPayload,
  knownUserId?: string | null,
): Promise<ResolvedPayer | null> => {
  const { admin, logWarning } = deps;

  // maybeSingle (not single) so a legitimate "no match" returns null instead of a
  // PGRST116 error. A genuine DB/permission error must surface — throwing here
  // fails the webhook so it retries, rather than masking it as "payer not found".
  const { data: byEmail, error: byEmailError } = await admin
    .from("profiles")
    .select("id, name, email, status")
    .eq("email", payload.data.email.toLowerCase())
    .maybeSingle();
  if (byEmailError) throw new Error(`Failed to look up payer by email: ${byEmailError.message}`);
  if (byEmail) return byEmail;

  // The transaction id is unique (payments.givebutter_transaction_id has a UNIQUE
  // index), and the row's user_id is set server-side from the authenticated member
  // at checkout — so this resolves to the member who actually initiated this
  // transaction, not an attacker-chosen one. Callers that already hold the row's
  // user_id (e.g. the refund path) pass it as knownUserId to skip the re-query.
  // Only query when the caller didn't already resolve a row. The refund path
  // passes the row's user_id directly — trust it even when null (a row that has
  // no user), rather than re-fetching the same row just to rediscover the null.
  let fallbackUserId = knownUserId ?? null;
  if (knownUserId === undefined) {
    const { data: paymentRow, error: paymentRowError } = await admin
      .from("payments")
      .select("user_id")
      .eq("givebutter_transaction_id", payload.data.id)
      .maybeSingle();
    if (paymentRowError) throw new Error(`Failed to look up payment for payer fallback: ${paymentRowError.message}`);
    fallbackUserId = paymentRow?.user_id ?? null;
  }
  if (!fallbackUserId) return null;

  const { data: byId, error: byIdError } = await admin
    .from("profiles")
    .select("id, name, email, status")
    .eq("id", fallbackUserId)
    .maybeSingle();
  if (byIdError) throw new Error(`Failed to look up payer profile by id: ${byIdError.message}`);

  if (byId) {
    // Surface email drift for observability (and to flag any anomalous fallback).
    // Log internal ids only — never the payer email.
    logWarning("Givebutter payer email no longer matches a profile; resolved via existing payment row", {
      action: "processGivebutterPayment.payerEmailDrift",
      extra: { transaction_id: payload.data.id, user_id: fallbackUserId },
    });
  }
  return byId;
};

const markWebhookLogProcessed = async (deps: ProcessorDeps, logId?: string): Promise<void> => {
  if (!logId) return;
  const { error } = await deps.admin
    .from("webhook_logs")
    .update({ processing_status: "processed", processed_at: new Date().toISOString() })
    .eq("id", logId);

  // The payment itself is already committed, so a failure here isn't worth
  // failing the webhook over — but a log stuck in pending/failed silently breaks
  // replay and admin tooling, so it must be visible.
  if (error) {
    deps.logError(new Error(`Failed to mark webhook log processed: ${error.message}`), {
      action: "processGivebutterPayment.markWebhookLogProcessed",
      extra: { log_id: logId },
    });
  }
};

/**
 * Resolve the status to persist, guarding against demotion.
 *
 * Givebutter can replay a stale webhook whose `data.status` is still "pending"
 * after a terminal status was already recorded (our own reconciliation cron and
 * webhook-activity replay can re-deliver it too). Only an incoming "pending" can
 * demote, so skip the lookup entirely in the common case.
 */
const resolveEffectiveStatus = async (deps: ProcessorDeps, payload: GivebutterPayload): Promise<string> => {
  if (payload.data.status !== "pending") return payload.data.status;

  const { data: existingPayment, error } = await deps.admin
    .from("payments")
    .select("payment_status")
    .eq("givebutter_transaction_id", payload.data.id)
    .maybeSingle();

  // Never swallow this: on a failed lookup we can't tell a new payment from a
  // settled one, and defaulting to the payload's "pending" would demote a
  // terminal status. Throw so the webhook retries instead.
  if (error) throw new Error(`Failed to look up payment status for demotion guard: ${error.message}`);

  const existingStatus = existingPayment?.payment_status ?? null;
  if (existingStatus && (TERMINAL_PAYMENT_STATUSES as readonly string[]).includes(existingStatus)) {
    return existingStatus;
  }
  return payload.data.status;
};

/**
 * Record money from a payer we can't attribute to a member.
 *
 * A Givebutter campaign takes money from anyone, so "no profile for this email"
 * is an ordinary public donation, not a processing failure. Throwing returns 500
 * from the webhook route, and both Givebutter and our reconciliation cron then
 * replay the same transaction indefinitely (WAFFLES-ADMIN-84).
 *
 * So keep the payment row with a null user (payments.user_id is nullable) — the
 * revenue is still captured and reconcilable by transaction id — skip every
 * member side effect (dues, scholarship, activation, email, push), and close the
 * webhook log so the retry loop ends.
 *
 * Never include the payer email in the log: Sentry is not a PII store.
 */
const recordUnmatchedPayment = async (
  deps: ProcessorDeps,
  payload: GivebutterPayload,
  logId: string | undefined,
): Promise<ProcessorResult> => {
  const { admin, logWarning } = deps;

  // Same demotion guard as the attributed path — a stale "pending" replay must not
  // overwrite a terminal status just because the payer has no profile.
  const effectiveStatus = await resolveEffectiveStatus(deps, payload);

  const { error: upsertError } = await admin.from("payments").upsert(
    {
      ...buildPaymentUpsertInput({
        payerId: null,
        transactionId: payload.data.id,
        amount: payload.data.amount,
        method: payload.data.payment_method,
        status: effectiveStatus,
        createdAt: payload.data.created_at,
      }),
      raw_webhook_data: payload.data as unknown as Json,
    },
    { onConflict: "givebutter_transaction_id" },
  );
  if (upsertError) throw new Error(`Failed to record unmatched payment: ${upsertError.message}`);

  logWarning("Givebutter payment has no matching profile; recorded without a member", {
    action: "processGivebutterPayment.unmatchedPayer",
    extra: { transaction_id: payload.data.id, amount: payload.data.amount, status: effectiveStatus },
  });

  await markWebhookLogProcessed(deps, logId);
  return { success: true, unmatched: true };
};

/**
 * Refund a payment row that was never attributed to a member (see
 * recordUnmatchedPayment). Only the payment status moves — there are no dues,
 * scholarship, rental or notification side effects to reverse for a non-member.
 */
const refundUnattributedPayment = async (
  deps: ProcessorDeps,
  payload: GivebutterPayload,
  logId: string | undefined,
  paymentId: string,
  refundedAt: string,
): Promise<ProcessorResult> => {
  const { admin, logWarning } = deps;

  const { error: refundError } = await admin
    .from("payments")
    .update({ payment_status: "refunded", refunded_at: refundedAt })
    .eq("id", paymentId);
  if (refundError) throw new Error(`Failed to refund unattributed payment ${paymentId}: ${refundError.message}`);

  logWarning("Givebutter refund on a payment with no matching profile; no member side effects applied", {
    action: "processGivebutterPayment.unmatchedPayer",
    extra: { transaction_id: payload.data.id, payment_id: paymentId },
  });

  await markWebhookLogProcessed(deps, logId);
  return { success: true, refund: true, unmatched: true };
};

export const processGivebutterPayment = async (
  deps: ProcessorDeps,
  payload: GivebutterPayload,
  rawPayload: string,
  existingLogId?: string,
): Promise<ProcessorResult> => {
  const { admin, sendEmail, sendPush, logError, logWarning } = deps;

  const parsedPayload = parseGivebutterRawPayload(rawPayload);
  const givebutterActivityId = getGivebutterActivityId(parsedPayload);
  const logId = await beginGivebutterWebhookLog(admin, {
    existingLogId,
    eventType: payload.event,
    parsedPayload,
    givebutterActivityId,
  });

  try {
    assertValidPaymentStatus(payload.data.status);

    const transaction = payload.data.transactions?.[0];

    if (transaction?.refunded === true) {
      // maybeSingle so a missing row is a clean null (not PGRST116); throw on a real
      // error so a DB failure isn't masked as "no existing payment" (which would
      // wrongly route to the insert path).
      const { data: existingPayment, error: existingPaymentError } = await admin
        .from("payments")
        .select("id, user_id")
        .eq("givebutter_transaction_id", payload.data.id)
        .maybeSingle();

      if (existingPaymentError) {
        throw new Error(`Failed to look up payment for refund: ${existingPaymentError.message}`);
      }

      if (existingPayment) {
        // A row with no user_id was deliberately recorded as an unattributed
        // public donation (recordUnmatchedPayment). Never re-resolve it by email:
        // a later profile that happens to share the payer's email would inherit
        // the refund and its member side effects. Status flip only.
        //
        // Otherwise apply the same email-drift resilience as the main path: if the
        // payer changed their profile email after this transaction was recorded,
        // resolve them from the row's own user_id instead of throwing on the miss.
        const payer =
          existingPayment.user_id === null ? null : await resolvePaymentPayer(deps, payload, existingPayment.user_id);

        if (!payer) {
          // Only a row with no user is an unattributed public donation. A row
          // that names a user we can't load is a data-integrity fault
          // (payments.user_id is ON DELETE CASCADE, so the row should have gone
          // with the profile) — refunding it as unattributed would silently skip
          // the dues, scholarship and rental reversals that member owes.
          if (existingPayment.user_id !== null) {
            throw new Error(
              `Payment ${existingPayment.id} references user ${existingPayment.user_id}, which has no profile — refusing to refund it as an unattributed donation`,
            );
          }

          return refundUnattributedPayment(
            deps,
            payload,
            logId,
            existingPayment.id,
            transaction.refunded_at || new Date().toISOString(),
          );
        }

        return processRefund(deps, logId, existingPayment.id, payer, transaction);
      }

      // No local payment row exists for this refunded transaction, so there is no
      // captured user_id to fall back to — email is the only signal. An unknown
      // payer is still recorded (with a null user) rather than thrown, so a
      // refunded public donation doesn't retry forever. maybeSingle + explicit
      // error check so a real DB failure surfaces (webhook retries) instead of
      // masking as "payer not found".
      const { data: payer, error: payerError } = await admin
        .from("profiles")
        .select("id")
        .eq("email", payload.data.email.toLowerCase())
        .maybeSingle();

      if (payerError) throw new Error(`Failed to look up payer by email: ${payerError.message}`);

      const { error: insertRefundError } = await admin.from("payments").insert({
        user_id: payer?.id ?? null,
        givebutter_transaction_id: payload.data.id,
        amount: payload.data.amount,
        payment_method: payload.data.payment_method,
        payment_status: "refunded",
        payment_date: payload.data.created_at,
        refunded_at: transaction.refunded_at || new Date().toISOString(),
        raw_webhook_data: payload.data as unknown as Json,
      });
      if (insertRefundError) throw new Error(`Failed to insert refunded payment: ${insertRefundError.message}`);

      await markWebhookLogProcessed(deps, logId);

      if (!payer) {
        logWarning("Givebutter refund has no matching profile; recorded without a member", {
          action: "processGivebutterPayment.unmatchedPayer",
          extra: { transaction_id: payload.data.id, amount: payload.data.amount },
        });
        return { success: true, refund: true, unmatched: true };
      }

      return { success: true, userId: payer.id, refund: true };
    }

    const payer = await resolvePaymentPayer(deps, payload);

    if (!payer) {
      return recordUnmatchedPayment(deps, payload, logId);
    }

    // Never demote a terminal status back to pending: that would silently drop the
    // member's dues and de-activate them until the next reconciliation pass.
    const effectiveStatus = await resolveEffectiveStatus(deps, payload);

    const { data: payment } = await admin
      .from("payments")
      .upsert(
        {
          ...buildPaymentUpsertInput({
            payerId: payer.id,
            transactionId: payload.data.id,
            amount: payload.data.amount,
            method: payload.data.payment_method,
            status: effectiveStatus,
            createdAt: payload.data.created_at,
          }),
          raw_webhook_data: payload.data as unknown as Json,
        },
        { onConflict: "givebutter_transaction_id" },
      )
      .select("id")
      .single();

    if (!payment) {
      throw new Error(`Failed to upsert payment for transaction: ${payload.data.id}`);
    }

    const lineItems = transaction?.line_items ?? [];
    const currentYear = new Date().getFullYear();

    for (const item of lineItems) {
      if (shouldSkipLineItem(item)) {
        continue;
      }

      const { data: existingDues } = await admin
        .from("dues_payments")
        .select("id")
        .eq("payment_id", payment.id)
        .eq("description", item.description);

      if (existingDues && existingDues.length > 0) {
        for (const record of existingDues) {
          const { error: updateDuesError } = await admin
            .from("dues_payments")
            .update({
              price: item.price,
              discount: item.discount,
              total: item.total,
            })
            .eq("id", record.id);
          if (updateDuesError) throw new Error(`Failed to update dues_payment: ${updateDuesError.message}`);
        }
      } else {
        const { error: insertDuesError } = await admin.from("dues_payments").insert({
          payment_id: payment.id,
          user_id: payer.id,
          description: item.description,
          item_type: item.subtype || item.type,
          price: item.price,
          discount: item.discount,
          total: item.total,
          quantity: item.quantity,
          category: categorizeGivebutterLineItem(item.description),
          dues_type: determineGivebutterDuesType(item.description),
          year: currentYear,
        });
        if (insertDuesError) throw new Error(`Failed to insert dues_payment: ${insertDuesError.message}`);
      }
    }

    const { data: allDuesForPayment } = await admin
      .from("dues_payments")
      .select("id, user_id")
      .eq("payment_id", payment.id);

    if (allDuesForPayment) {
      const needsBackfillIds = collectNeedsPaidByBackfillIds(allDuesForPayment, payer.id);
      for (const rowId of needsBackfillIds) {
        const { error: backfillError } = await admin
          .from("dues_payments")
          .update({ paid_by_user_id: payer.id })
          .eq("id", rowId);
        if (backfillError) throw new Error(`Failed to backfill paid_by_user_id: ${backfillError.message}`);
      }
    }

    const totalDiscount = computeTotalDiscount(lineItems);
    if (totalDiscount > 0) {
      await syncScholarshipDiscountFromGivebutter(deps, payer.id, currentYear, totalDiscount, payload.data.id);
    }

    const rentalId = payload.data.custom_rental_id || payload.data.custom_fields?.rental_id;
    if (rentalId) {
      const { error: rentalError } = await admin
        .from("bike_rentals")
        .update({
          status: "reserved",
          deposit_paid: true,
          payment_transaction_id: payload.data.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", rentalId)
        .eq("status", "pending_payment");
      if (rentalError) throw new Error(`Failed to update bike rental: ${rentalError.message}`);
    }

    const { data: allDuesPaymentRows } = await admin
      .from("dues_payments")
      .select("user_id")
      .eq("payment_id", payment.id);

    const recipientIds = collectRecipientIds(allDuesPaymentRows ?? [], payer.id);

    const activatedIds: string[] = [];
    for (const recipientId of recipientIds) {
      const { data: recipientProfile } = await admin
        .from("profiles")
        .select("id, status")
        .eq("id", recipientId)
        .single();

      if (!recipientProfile) continue;

      const wasActivated = await activateIfPaid(admin, recipientId, currentYear);
      if (wasActivated) {
        activatedIds.push(recipientId);
      }
    }

    if (logId) {
      await admin
        .from("webhook_logs")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", logId);
    }

    // Member-facing notifications fire only once the transaction has settled.
    // Pending rows (e.g. unsettled ACH) still record the payment + dues above and
    // run activation (which self-gates on succeeded dues), but defer
    // email/push/analytics until reconciliation replays the settled transaction as
    // succeeded — otherwise the payer gets a premature, then duplicate, email.
    if (payload.data.status === "succeeded") {
      try {
        const deliverableLineItems = lineItems.filter((item) => !shouldSkipLineItem(item));
        const isDonationOnly = isDonationOnlyLineItems(deliverableLineItems, categorizeGivebutterLineItem);

        for (const recipientId of recipientIds) {
          try {
            const { data: recipientProfile } = await admin
              .from("profiles")
              .select("id, name, email")
              .eq("id", recipientId)
              .single();

            if (!recipientProfile) continue;

            const duesStatusResult = await getMemberDuesStatus(admin, recipientId);
            if (duesStatusResult.error) {
              logError(duesStatusResult.error, {
                action: "processGivebutterPayment.recipientDuesStatus",
                extra: { recipientId },
              });
            }

            const hasPaidDues = duesStatusResult.data?.has_paid_base_dues ?? false;
            const firstName = recipientProfile.name?.split(" ")[0] || "there";
            const portalUrl = `${getAppUrl()}/member/dashboard`;

            identifyFromDb(recipientId);

            if (isDonationOnly) {
              const formattedAmount = payload.data.amount.toLocaleString("en-US", {
                style: "currency",
                currency: "USD",
              });
              const { subject, baseContent, templateContent } = await getEmailSendProps(
                "donation_thanks",
                { firstName, amount: formattedAmount },
                { defaultSubject: "Thank you for your donation! - Waffles & House", memberId: recipientProfile.id },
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
                templateVariables: { firstName, amount: payload.data.amount },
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
                    ? "You're on the roster — Waffles & House"
                    : "Payment received - Waffles & House",
                  memberId: recipientProfile.id,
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
                templateVariables: { firstName, amount: payload.data.amount, isFullyPaid: hasPaidDues, portalUrl },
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

        track(payer.id, EVENTS.PAYMENT_RECEIVED, {
          amount: payload.data.amount,
          method: payload.data.payment_method,
        });
      } catch (sideEffectError) {
        logError(sideEffectError, { action: "processGivebutterPayment.sideEffects" });
      }
    }

    return { success: true, userId: payer.id };
  } catch (error) {
    if (logId) {
      await admin
        .from("webhook_logs")
        .update({
          processing_status: "failed",
          error_message: error instanceof Error ? error.message : "Unknown error",
          processed_at: new Date().toISOString(),
        })
        .eq("id", logId);
    }

    throw error;
  }
};

const syncScholarshipDiscountFromGivebutter = async (
  deps: ProcessorDeps,
  userId: string,
  year: number,
  observedPaymentDiscount: number,
  transactionId: string,
): Promise<void> => {
  const { admin, client, logError, logWarning } = deps;
  const { data: scholarship, error: scholarshipError } = await admin
    .from("scholarships")
    .select("id, status, givebutter_discount_code_id, discount_amount")
    .eq("user_id", userId)
    .eq("year", year)
    .in("status", ["assigned", "used"])
    .single();

  if (scholarshipError && scholarshipError.code !== "PGRST116") {
    throw new Error(`Failed to lookup assigned scholarship: ${scholarshipError.message}`);
  }

  if (!scholarship) {
    logWarning("Discount on payment without matching assigned scholarship", {
      action: "processGivebutterPayment.discount",
      extra: { user_id: userId, year, observedPaymentDiscount, transaction_id: transactionId },
    });
    return;
  }

  if (scholarship.status === "used") {
    return;
  }

  const expectedDiscount = scholarship.discount_amount;
  if (expectedDiscount == null || Math.abs(observedPaymentDiscount - expectedDiscount) > 0.01) {
    logWarning("Discount on payment does not match scholarship amount; skipping scholarship sync", {
      action: "processGivebutterPayment.discountAmountMismatch",
      extra: {
        scholarship_id: scholarship.id,
        expectedDiscount,
        observedPaymentDiscount,
        transaction_id: transactionId,
      },
    });
    return;
  }

  if (!scholarship.givebutter_discount_code_id) {
    logError(new Error("Scholarship missing givebutter_discount_code_id"), {
      action: "processGivebutterPayment.discount",
      extra: { scholarship_id: scholarship.id },
    });
    return;
  }

  // Single-code fetch is campaign-scoped; scholarship codes live on the base-dues campaign.
  const { data: tierRow, error: tierError } = await admin
    .from("givebutter_active_tier")
    .select("campaign_id")
    .eq("tier", "base_dues")
    .maybeSingle();
  // A real DB/permission error must surface (so the webhook retries), not be
  // mistaken for an unconfigured campaign.
  if (tierError) {
    throw new Error(`Failed to look up base-dues campaign: ${tierError.message}`);
  }
  const baseDuesCampaignId = tierRow?.campaign_id;
  if (baseDuesCampaignId == null) {
    logError(new Error("Base Dues campaign not configured; cannot sync scholarship code"), {
      action: "processGivebutterPayment.noBaseDuesCampaign",
      extra: { scholarship_id: scholarship.id },
    });
    return;
  }

  let gbCode: Awaited<ReturnType<typeof client.getDiscountCode>> | null = null;
  try {
    gbCode = await client.getDiscountCode(baseDuesCampaignId, scholarship.givebutter_discount_code_id);
  } catch (error) {
    if (error instanceof GivebutterApiError && error.code === "not_found") {
      logWarning("Scholarship discount code not found in Givebutter; marking used without code snapshot", {
        action: "processGivebutterPayment.discountCodeNotFound",
        extra: { scholarship_id: scholarship.id, gb_code_id: scholarship.givebutter_discount_code_id },
      });
      const { error: staleClearError } = await admin
        .from("scholarships")
        .update({
          status: "used",
          used_at: new Date().toISOString(),
          givebutter_discount_code_id: null,
          givebutter_last_synced_at: new Date().toISOString(),
        })
        .eq("id", scholarship.id);
      if (staleClearError) throw new Error(`Failed to mark scholarship used: ${staleClearError.message}`);
      return;
    }
    logError(error, {
      action: "processGivebutterPayment.getDiscountCode",
      extra: { scholarship_id: scholarship.id, gb_code_id: scholarship.givebutter_discount_code_id },
    });
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to sync scholarship discount from Givebutter: ${message}`);
  }

  if (gbCode.used <= 0) {
    logWarning("Discount on payment but member's scholarship code shows used=0", {
      action: "processGivebutterPayment.discountMismatch",
      extra: { scholarship_id: scholarship.id, observedPaymentDiscount, transaction_id: transactionId },
    });
    return;
  }

  const { error: updateError } = await admin
    .from("scholarships")
    .update({
      status: "used",
      used_at: new Date().toISOString(),
      givebutter_used: gbCode.used,
      givebutter_active: gbCode.active,
      givebutter_last_synced_at: new Date().toISOString(),
    })
    .eq("id", scholarship.id);
  if (updateError) throw new Error(`Failed to mark scholarship used: ${updateError.message}`);
};

const processRefund = async (
  deps: ProcessorDeps,
  webhookLogId: string | undefined,
  paymentId: string,
  payer: RefundPayer,
  transaction: GivebutterTransaction,
): Promise<ProcessorResult> => {
  const { admin } = deps;
  const { skipped } = await applyRefundToPayment(
    deps,
    paymentId,
    payer,
    transaction.refunded_at || new Date().toISOString(),
    transaction.id,
    transaction.amount,
  );

  if (webhookLogId) {
    await admin
      .from("webhook_logs")
      .update({ processing_status: "processed", processed_at: new Date().toISOString() })
      .eq("id", webhookLogId);
  }

  return { success: true, userId: payer.id, refund: true, skipped };
};
