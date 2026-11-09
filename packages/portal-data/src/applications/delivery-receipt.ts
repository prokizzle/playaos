import { dbAdmin } from "@playa-os/db/client";
import { applicationWorkflowDeliveries as receipts } from "@playa-os/db/schema/applications";
import { and, eq, lt, or } from "drizzle-orm";

import { createHash } from "node:crypto";

export class DeliveryRecoveryRequired extends Error {
  constructor() {
    super(
      "Invitation delivery needs review before retrying. Check the email provider and delivery receipt; no second email was sent.",
    );
  }
}

/** The provider provably did not accept the invitation. The claim was released, so a retry may send. */
export class DeliveryNotSent extends Error {}

/** A `pending` claim older than this belongs to a process that died mid-send. */
export const STUCK_PENDING_MS = 10 * 60 * 1000;

export function invitationOperationKey(parts: readonly unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

/**
 * Send once per operation key. SMTP/HTTP timeouts cannot prove non-delivery, so an ambiguous
 * failure keeps the claim as `uncertain` for explicit admin recovery
 * ({@link releaseStuckInvitationDeliveries}). A definite failure (`notSent`: suppressed recipient,
 * provider 4xx rejection, nothing dispatched) releases the claim so the next attempt can send.
 */
export async function deliverInvitationOnce(input: {
  orgId: string;
  applicationId: string;
  operationKey: string;
  interviewerId?: string | null;
  send: () => Promise<{ success: boolean; id?: string; error?: string; notSent?: boolean }>;
}): Promise<void> {
  const where = and(eq(receipts.operationKey, input.operationKey), eq(receipts.orgId, input.orgId));
  const claimed = await dbAdmin
    .insert(receipts)
    .values({
      operationKey: input.operationKey,
      orgId: input.orgId,
      applicationId: input.applicationId,
      status: "pending",
      interviewerId: input.interviewerId ?? null,
    })
    .onConflictDoNothing()
    .returning({ operationKey: receipts.operationKey });
  if (claimed.length === 0) {
    const [prior] = await dbAdmin.select().from(receipts).where(where);
    if (prior?.status === "accepted") return;
    throw new DeliveryRecoveryRequired();
  }
  let result: Awaited<ReturnType<typeof input.send>> | undefined;
  try {
    result = await input.send();
  } catch {
    result = undefined;
  }
  if (result?.success) {
    const recorded = await dbAdmin
      .update(receipts)
      .set({ status: "accepted", providerMessageId: result.id ?? null, updatedAt: new Date().toISOString() })
      .where(where)
      .then(
        () => true,
        () => false,
      );
    if (recorded) return;
    // Accepted but unrecorded: fall through to `uncertain` so nobody resends blindly.
  }
  if (result && !result.success && result.notSent) {
    // If this delete fails the pending claim still blocks a blind resend; admin recovery clears it.
    await dbAdmin
      .delete(receipts)
      .where(and(where, eq(receipts.status, "pending")))
      .catch(() => undefined);
    throw new DeliveryNotSent(`Invitation email was not sent: ${result.error ?? "the provider rejected it"}`);
  }
  // If this update also fails, pending still blocks blind resend on retry.
  await dbAdmin
    .update(receipts)
    .set({ status: "uncertain", updatedAt: new Date().toISOString() })
    .where(where)
    .catch(() => undefined);
  throw new DeliveryRecoveryRequired();
}

/**
 * The receipt for this operation key, if one was claimed: the interviewer it was sent for, and
 * whether the provider `accepted` it (a delivered invitation that may still be unrecorded).
 */
export async function getInvitationDeliverySelection(orgId: string, operationKey: string) {
  const [prior] = await dbAdmin
    .select({ interviewerId: receipts.interviewerId, status: receipts.status })
    .from(receipts)
    .where(and(eq(receipts.orgId, orgId), eq(receipts.operationKey, operationKey)));
  return prior;
}

/**
 * Admin recovery for an invitation stuck behind an `uncertain` (or abandoned `pending`) claim.
 * Call only after checking the provider: once released, the next invite attempt sends again.
 * The re-send reuses the operation key as the provider idempotency key, so Resend still
 * de-duplicates it if the original was in fact accepted within the last 24 hours.
 * `accepted` receipts are never released. Returns how many claims were cleared.
 */
export async function releaseStuckInvitationDeliveries(orgId: string, applicationId: string): Promise<number> {
  const stuckBefore = new Date(Date.now() - STUCK_PENDING_MS).toISOString();
  const released = await dbAdmin
    .delete(receipts)
    .where(
      and(
        eq(receipts.orgId, orgId),
        eq(receipts.applicationId, applicationId),
        or(eq(receipts.status, "uncertain"), and(eq(receipts.status, "pending"), lt(receipts.updatedAt, stuckBefore))),
      ),
    )
    .returning({ operationKey: receipts.operationKey });
  return released.length;
}
