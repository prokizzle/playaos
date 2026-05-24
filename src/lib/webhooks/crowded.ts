import { logInfo, logWarning } from "@playa-os/portal-infra/errors/logger";
import { eq } from "drizzle-orm";

import { db } from "@/lib/drizzle";
import { organizations, payments } from "@/lib/drizzle/schema/schema";

interface PaymentEvent {
  crowdedIntentId: string;
  crowdedPaymentId: string;
  profileId?: string;
}

interface ApplicationEvent {
  crowdedChapterId: string;
  status: "approved" | "rejected";
  rejectionReason?: string;
}

async function findPaymentByIntentId(intentId: string) {
  const rows = await db.select().from(payments).where(eq(payments.crowdedIntentId, intentId));
  return rows[0] ?? null;
}

export async function processCrowdedPaymentSucceeded({ crowdedIntentId, crowdedPaymentId, profileId }: PaymentEvent) {
  const payment = await findPaymentByIntentId(crowdedIntentId);

  if (!payment) {
    logWarning("No payment found for Crowded intent", {
      action: "webhook:crowded.payment_succeeded",
      extra: { crowdedIntentId, profileId },
    });
    return;
  }

  // Idempotency: already processed
  if (payment.crowdedPaymentId) {
    logInfo("Duplicate payment.succeeded — skipping", {
      action: "webhook:crowded.payment_succeeded",
      extra: { crowdedIntentId, paymentId: payment.id },
    });
    return;
  }

  // Write profileId to userId if the pre-created record has no owner yet (SDK-initiated flow).
  await db
    .update(payments)
    .set({
      paymentStatus: "succeeded",
      crowdedPaymentId,
      paymentDate: new Date().toISOString(),
      ...(profileId && !payment.userId ? { userId: profileId } : {}),
    })
    .where(eq(payments.id, payment.id));

  logInfo("Payment succeeded", {
    action: "webhook:crowded.payment_succeeded",
    extra: { paymentId: payment.id, crowdedPaymentId, profileId },
  });
}

export async function processCrowdedPaymentFailed({
  crowdedIntentId,
  crowdedPaymentId: _crowdedPaymentId,
}: PaymentEvent) {
  const payment = await findPaymentByIntentId(crowdedIntentId);

  if (!payment) {
    logWarning("No payment found for Crowded intent", {
      action: "webhook:crowded.payment_failed",
      extra: { crowdedIntentId },
    });
    return;
  }

  await db.update(payments).set({ paymentStatus: "failed" }).where(eq(payments.id, payment.id));
}

export async function processCrowdedRefundProcessed({
  crowdedIntentId,
  crowdedPaymentId: _crowdedPaymentId,
}: PaymentEvent) {
  const payment = await findPaymentByIntentId(crowdedIntentId);

  if (!payment) {
    logWarning("No payment found for Crowded intent on refund", {
      action: "webhook:crowded.refund_processed",
      extra: { crowdedIntentId },
    });
    return;
  }

  await db
    .update(payments)
    .set({ paymentStatus: "refunded", refundedAt: new Date().toISOString() })
    .where(eq(payments.id, payment.id));
}

export async function processCrowdedApplicationApproved({
  crowdedChapterId,
}: Pick<ApplicationEvent, "crowdedChapterId">) {
  const orgs = await db.select().from(organizations).where(eq(organizations.crowdedChapterId, crowdedChapterId));

  const org = orgs[0];
  if (!org) {
    logWarning("No org found for Crowded chapter on application.approved", {
      action: "webhook:crowded.application_approved",
      extra: { crowdedChapterId },
    });
    return;
  }

  await db.update(organizations).set({ crowdedStatus: "active" }).where(eq(organizations.id, org.id));

  logInfo("Crowded application approved", {
    action: "webhook:crowded.application_approved",
    extra: { orgId: org.id },
  });
}

export async function processCrowdedApplicationRejected({
  crowdedChapterId,
  rejectionReason,
}: Pick<ApplicationEvent, "crowdedChapterId" | "rejectionReason">) {
  const orgs = await db.select().from(organizations).where(eq(organizations.crowdedChapterId, crowdedChapterId));

  const org = orgs[0];
  if (!org) {
    logWarning("No org found for Crowded chapter on application.rejected", {
      action: "webhook:crowded.application_rejected",
      extra: { crowdedChapterId },
    });
    return;
  }

  await db.update(organizations).set({ crowdedStatus: "rejected" }).where(eq(organizations.id, org.id));

  logInfo("Crowded application rejected", {
    action: "webhook:crowded.application_rejected",
    extra: { orgId: org.id, reason: rejectionReason },
  });
}
