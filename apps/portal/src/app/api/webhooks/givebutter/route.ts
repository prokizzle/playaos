import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { givebutterIntegrations, organizations, webhookLogs } from "@playa-os/db/schema";
import { resolveGivebutterSecrets } from "@playa-os/portal-data/givebutter/credentials";
import {
  type GivebutterPaymentPayload,
  INVALID_PAYLOAD_ERROR,
  INVALID_PAYMENT_STATUS_ERROR,
  PAYER_NOT_FOUND_ERROR,
  PAYMENT_ORG_MISMATCH_ERROR as PAYMENT_PROCESSOR_ORG_MISMATCH_ERROR,
  processGivebutterPayment,
} from "@playa-os/portal-data/givebutter/processors/process-payment";
import {
  ATTENDEE_AMBIGUOUS_ERROR,
  ATTENDEE_NOT_FOUND_ERROR,
  type GivebutterTicketPayload,
  PAYMENT_ORG_MISMATCH_ERROR,
  processGivebutterTicket,
  type TicketResult,
} from "@playa-os/portal-data/givebutter/processors/process-ticket";
import { matchGlobalAccountByEmail } from "@playa-os/portal-data/members/account-by-email";
import { createMemberForOrg } from "@playa-os/portal-data/members/admin";
import { canonicalEmail } from "@playa-os/portal-data/members/canonical-email";
import { provisionMembership } from "@playa-os/portal-data/members/provision";
import { storeVerifiedRefundEvent } from "@playa-os/portal-data/payments/refund-inbox";
import { logError, logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyGivebutterSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import type { GivebutterRefundPayload } from "@playa-os/queue";
import { enqueue } from "@playa-os/queue";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, sql } from "drizzle-orm";

import { enqueueInviteEmail } from "@/lib/members/invite-email";

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Stable idempotency key for live Givebutter deliveries (PLA-1213 / webhook_logs). */
function givebutterProviderEventId(event: unknown): { eventType: string; providerEventId: string | null } {
  if (!isRecord(event)) return { eventType: "unknown", providerEventId: null };
  const eventType = typeof event.event === "string" ? event.event : "unknown";
  const data = isRecord(event.data) ? event.data : null;
  if (!data) return { eventType, providerEventId: null };
  if (typeof data.id === "string" || typeof data.id === "number") {
    return { eventType, providerEventId: `${eventType}:${data.id}` };
  }
  if (
    eventType === "refund.created" &&
    (typeof data.transaction_id === "string" || typeof data.transaction_id === "number")
  ) {
    return { eventType, providerEventId: `${eventType}:${data.transaction_id}` };
  }
  return { eventType, providerEventId: null };
}

/**
 * Claim a webhook_logs row before processing (PLA-1213). On a unique conflict, a
 * prior `processed` row is a true duplicate; pending/failed rows are retried.
 */
async function claimGivebutterWebhookLog(params: {
  orgId: string;
  eventType: string;
  payload: unknown;
  providerEventId: string | null;
}): Promise<{ logId: string; duplicate: boolean }> {
  try {
    const [row] = await dbAdmin
      .insert(webhookLogs)
      .values({
        provider: "givebutter",
        eventType: params.eventType,
        payload: params.payload as Record<string, unknown>,
        orgId: params.orgId,
        providerEventId: params.providerEventId,
        processingStatus: "pending",
      })
      .returning({ id: webhookLogs.id });
    if (!row) throw new Error("webhook_logs insert returned no row");
    return { logId: row.id, duplicate: false };
  } catch (err) {
    if (!isUniqueViolation(err) || !params.providerEventId) throw err;
    const existing = await dbAdmin.query.webhookLogs.findFirst({
      where: and(
        eq(webhookLogs.provider, "givebutter"),
        eq(webhookLogs.providerEventId, params.providerEventId),
        eq(webhookLogs.orgId, params.orgId),
      ),
      columns: { id: true, processingStatus: true },
    });
    if (existing?.processingStatus === "processed") {
      return { logId: existing.id, duplicate: true };
    }
    if (existing) return { logId: existing.id, duplicate: false };
    throw err;
  }
}

async function finalizeGivebutterWebhookLog(
  logId: string,
  status: "processed" | "failed",
  errorMessage?: string,
): Promise<void> {
  await dbAdmin
    .update(webhookLogs)
    .set({
      processingStatus: status,
      processedAt: status === "processed" ? new Date().toISOString() : null,
      errorMessage: errorMessage ?? null,
    })
    .where(eq(webhookLogs.id, logId));
}

/** Narrow a verified webhook body to a ticket.created payload before dispatching. */
function isTicketCreatedPayload(value: unknown): value is GivebutterTicketPayload {
  if (typeof value !== "object" || value === null) return false;
  const event = (value as { event?: unknown }).event;
  if (event !== "ticket.created") return false;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  return (
    !!data &&
    typeof data.id === "string" &&
    typeof data.email === "string" &&
    typeof data.title === "string" &&
    typeof data.created_at === "string" &&
    typeof data.transaction_id === "string" &&
    typeof data.price === "number"
  );
}

/** Narrow a verified webhook body to a transaction.succeeded payload before dispatching. */
function isPaymentPayload(value: unknown): value is GivebutterPaymentPayload {
  if (typeof value !== "object" || value === null) return false;
  if ((value as { event?: unknown }).event !== "transaction.succeeded") return false;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  // Validate every field the processor reads — an unsound predicate would let a malformed but
  // signed payload through and 500-loop on the missing fields.
  return (
    !!data &&
    typeof data.id === "string" &&
    typeof data.email === "string" &&
    typeof data.created_at === "string" &&
    !Number.isNaN(Date.parse(data.created_at)) &&
    typeof data.amount === "number" &&
    typeof data.payment_method === "string" &&
    typeof data.status === "string"
  );
}

interface GivebutterRefundCreatedPayload {
  event: "refund.created";
  data: {
    transaction_id: string | number;
  };
}

/** Narrow a verified webhook body to the standalone refund event Givebutter provisions. */
function isRefundCreatedPayload(value: unknown): value is GivebutterRefundCreatedPayload {
  if (typeof value !== "object" || value === null) return false;
  if ((value as { event?: unknown }).event !== "refund.created") return false;
  const data = (value as { data?: unknown }).data as Record<string, unknown> | undefined;
  return !!data && (typeof data.transaction_id === "string" || typeof data.transaction_id === "number");
}

async function enqueueRefund(params: { host: string; orgId: string; transactionId: string }): Promise<Response | null> {
  try {
    const refundPayload: GivebutterRefundPayload = {
      type: "givebutter_refund",
      transactionId: params.transactionId,
      orgId: params.orgId,
      retryCount: 0,
    };
    await enqueue("givebutter_refund", refundPayload);
    return null;
  } catch (enqueueError) {
    logWarning("Failed to enqueue Givebutter refund", {
      action: "webhook:givebutter",
      extra: {
        ...params,
        error: enqueueError instanceof Error ? enqueueError.message : "unknown",
      },
    });
    return new Response(JSON.stringify({ error: "Refund enqueue failed" }), { status: 500 });
  }
}

/**
 * Givebutter inbound webhook receiver (PLA-656, re-homed from the deleted root
 * route src/app/api/webhooks/givebutter/route.ts — ADR-031). Resolves the org
 * from the host header, loads that org's givebutter_integrations row via dbAdmin,
 * verifies the signature header against the stored webhook secret, and dispatches
 * to the Givebutter payment/ticket processors and refund queue.
 */
export async function POST(request: NextRequest) {
  const signature = request.headers.get("signature") ?? "";
  const rawPayload = await request.text();

  const host = request.headers.get("x-org-host") ?? request.headers.get("host") ?? "";
  const subdomain = host.split(".")[0] ?? "";
  const org = subdomain
    ? await dbAdmin.query.organizations.findFirst({
        where: eq(organizations.slug, subdomain),
        columns: { id: true },
      })
    : null;

  const integration = org
    ? await dbAdmin.query.givebutterIntegrations.findFirst({
        where: and(eq(givebutterIntegrations.orgId, org.id), eq(givebutterIntegrations.isActive, true)),
        columns: { credentialsVaultId: true, apiKey: true, webhookSecret: true },
      })
    : null;

  // The per-org provisioned signing secret is authoritative (PLA-766) — there is
  // no global env fallback. An org with no active, provisioned integration cannot
  // be verified and is rejected. Secret resolves from Vault (ADR-053).
  const orgId = org?.id;
  const secret = integration ? (await resolveGivebutterSecrets(integration)).webhookSecret : undefined;

  if (!orgId || !secret) {
    logWarning("Givebutter webhook rejected: no active integration with a webhook secret", {
      action: "webhook:givebutter",
      extra: { host, reason: "no_integration" },
    });
    return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
  }

  if (!verifyGivebutterSignature(rawPayload, signature, secret)) {
    logWarning("Givebutter webhook signature verification failed", {
      action: "webhook:givebutter",
      extra: { host, orgId, reason: "bad_signature" },
    });
    return new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(rawPayload);
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), { status: 400 });
  }

  // Persist the verified payload for audit + replay (PLA-1213 / PLA-824). Claim before
  // processing so concurrent Givebutter retries share one log row.
  const { eventType, providerEventId } = givebutterProviderEventId(event);
  let logId: string;
  try {
    const claimed = await claimGivebutterWebhookLog({
      orgId,
      eventType,
      payload: event,
      providerEventId,
    });
    if (claimed.duplicate) {
      return new Response(JSON.stringify({ received: true, orgId, duplicate: true }), { status: 200 });
    }
    logId = claimed.logId;
  } catch (claimError) {
    logWarning("Givebutter webhook_logs claim failed", {
      action: "webhook:givebutter",
      extra: {
        host,
        orgId,
        error: claimError instanceof Error ? claimError.message : "unknown",
      },
    });
    return new Response(JSON.stringify({ error: "Logging failed" }), { status: 500 });
  }

  const markProcessed = () => finalizeGivebutterWebhookLog(logId, "processed");
  const markFailed = (message: string) => finalizeGivebutterWebhookLog(logId, "failed", message);

  // ticket.created records dues (PLA-529) and, for an unknown email, auto-creates an invited
  // member then re-processes so the dues line records against the new member (PLA-530).
  if (isTicketCreatedPayload(event)) {
    let result = await processGivebutterTicket({ db: dbAdmin }, event, orgId);

    if (!result.success && result.error === ATTENDEE_NOT_FOUND_ERROR) {
      // PLA-530: the ticket email matches no member in this org. Create one — createMemberForOrg
      // provisions a Supabase auth user and an "invite_sent" profile, so the buyer can actually
      // sign in (membership resolves by (orgId, supabaseUserId), so an auth user is required).
      // "invite_sent" does not count against the member plan cap, so a paid buyer is never
      // blocked. Member creation needs an external auth write, so it runs here, outside the
      // processor's dues transaction; then we re-process to record the dues line and send the invite.
      const notFound = result;

      // Resolve (link or create) the member under a lock on the canonical identity (#1954 review).
      // Without it, two concurrent deliveries carrying different Gmail dot-variants of a brand-new
      // buyer both see "none" and both create an auth user: Supabase's duplicate check is on the
      // raw address, so an exact-address conflict cannot catch it. The key is the canonical address
      // and is global, because auth users are.
      //
      // Every database step inside runs on `lockTx` itself. The pool is capped at 3 connections
      // (packages/db/src/client.ts), so a lock holder that also borrowed a second connection could
      // deadlock the pool under three concurrent new buyers. The invite and the dues re-process
      // need their own connections, so they run after the lock commits; by then the new or linked
      // profile is committed and a waiting delivery finds the account and takes the link path.
      const resolution = await dbAdmin.transaction(
        async (lockTx): Promise<{ profileId: string; email: string } | TicketResult> => {
          await lockTx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${`givebutter-account:${canonicalEmail(event.data.email)}`}))`,
          );

          // PLA-826: link an existing Supabase auth user (multi-camp buyer with no profile in this
          // org) instead of creating a duplicate.
          const linkExistingAccount = async (supabaseUserId: string, email: string) => {
            try {
              const { profileId } = await provisionMembership(lockTx, {
                supabaseUserId,
                email,
                firstName: "",
                lastName: "",
                role: "member",
                status: "invite_sent",
                orgId,
              });
              return { profileId, email };
            } catch (provisionError) {
              logWarning("Givebutter found an auth user but linking the profile failed", {
                action: "webhook:givebutter",
                extra: {
                  host,
                  orgId,
                  supabaseUserId,
                  error: provisionError instanceof Error ? provisionError.message : "unknown",
                },
              });
              // Transient DB failures during linking must retry — don't ack as attendee-not-found.
              return { success: false, error: "Failed to link Givebutter attendee to org" };
            }
          };

          // PLA-1186: look for the auth account BEFORE creating one. createMemberForOrg keys on the
          // exact address, so a Gmail dot-variant (first.last@ for a firstlast@ account) would mint
          // a second auth user and a phantom profile that holds the dues while the real member shows
          // unpaid (WAFW-462). The profile is linked under the account's own address.
          const account = await matchGlobalAccountByEmail(lockTx, event.data.email);

          if (account.kind === "ambiguous") {
            // Several accounts share this identity. Guessing could hand one person's dues and camp
            // access to another, and creating a member would add yet another variant — do neither.
            logWarning("Givebutter ticket attendee matches several auth accounts; not linking or creating", {
              action: "webhook:givebutter",
              extra: { host, orgId, candidates: account.candidates },
            });
            return { success: false, error: ATTENDEE_AMBIGUOUS_ERROR };
          }
          if (account.kind === "match") {
            return linkExistingAccount(account.row.id, account.row.email ?? event.data.email);
          }

          // "none" is authoritative, not a lag window: global_accounts is written by a synchronous
          // AFTER INSERT OR UPDATE OF email trigger on auth.users (PLA-842), in the same transaction
          // as the auth write, and existing users were backfilled. An existing account under any
          // dot-variant of this address would already have matched above. The invite_sent member
          // does not count against the plan cap, so createMemberForOrg runs no query off `lockTx`.
          const created = await createMemberForOrg({
            db: lockTx,
            orgId,
            actorProfileId: "system:givebutter-webhook",
            firstName: "",
            lastName: "",
            email: event.data.email,
            role: "member",
            status: "invite_sent",
          });

          if (created.ok) return { profileId: created.value.profileId, email: event.data.email };

          if (created.code === "conflict") {
            // The auth user exists but did not resolve above (e.g. created outside the trigger's
            // reach). Re-resolve on the same connection; link only an unambiguous account.
            const retry = await matchGlobalAccountByEmail(lockTx, event.data.email);
            if (retry.kind === "match") {
              return linkExistingAccount(retry.row.id, retry.row.email ?? event.data.email);
            }
            if (retry.kind === "ambiguous") return { success: false, error: ATTENDEE_AMBIGUOUS_ERROR };
            logWarning("Givebutter ticket attendee unknown and auth user lookup by email failed", {
              action: "webhook:givebutter",
              extra: { host, orgId, email: event.data.email },
            });
            return notFound;
          }

          logWarning("Givebutter ticket attendee unknown and member auto-create did not succeed", {
            action: "webhook:givebutter",
            extra: { host, orgId, code: created.code, error: created.error },
          });
          // `internal` is a transient Supabase or database failure: retry, or the ticket's dues are
          // dropped for good. `validation` and `plan_limit` will not change on retry, so those stay
          // acked as attendee-not-found.
          if (created.code === "internal") {
            return { success: false, error: "Failed to create Givebutter attendee member" };
          }
          return notFound;
        },
      );

      if ("profileId" in resolution) {
        // The member profile now exists in this org — send the welcome/invite. The invite is about
        // account access, not this ticket's dues line, so it is intentionally sent on member
        // creation and NOT gated on the dues re-process below: best-effort (logged, never 500'd),
        // and a retry won't re-enter this branch (the member already exists), so exactly one invite
        // goes out.
        try {
          await enqueueInviteEmail(dbAdmin, {
            orgId,
            profileId: resolution.profileId,
            email: resolution.email,
            name: null,
            // `subdomain` is the org's slug (the org was resolved by `slug === subdomain`);
            // the webhook host is the API host, so derive the camp origin from the slug.
            origin: orgOrigin(subdomain),
          });
        } catch (inviteError) {
          logWarning("Givebutter auto-created a member but the invite email enqueue failed", {
            action: "webhook:givebutter",
            extra: {
              host,
              orgId,
              profileId: resolution.profileId,
              error: inviteError instanceof Error ? inviteError.message : "unknown",
            },
          });
        }
        // Record the dues line against the resolved profile, not by re-matching the ticket email:
        // a linked membership can carry a different profile email (#1954 review).
        result = await processGivebutterTicket({ db: dbAdmin }, event, orgId, {
          attendeeProfileId: resolution.profileId,
        });
      } else {
        result = resolution;
      }
    }

    if (!result.success) {
      logWarning("Givebutter ticket.created processing did not complete", {
        action: "webhook:givebutter",
        extra: { host, orgId, error: result.error },
      });
      // Non-retryable anomalies are acked with 200: an unknown attendee we couldn't auto-create, an
      // attendee email matching several people (PLA-1186), or a cross-org transaction-id collision.
      // Every other failure returns 500 so Givebutter retries.
      if (
        result.error !== ATTENDEE_NOT_FOUND_ERROR &&
        result.error !== ATTENDEE_AMBIGUOUS_ERROR &&
        result.error !== PAYMENT_ORG_MISMATCH_ERROR
      ) {
        await markFailed(result.error ?? "Processing failed");
        return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
      }
    }
    await markProcessed();
    return new Response(JSON.stringify({ received: true, orgId, event: "ticket.created" }), { status: 200 });
  }

  // transaction.succeeded: a refund (transactions[0].refunded) hands off to the PLA-720
  // refund queue; otherwise record the payment + dues line items + add-on purchases (PLA-823).
  if (isPaymentPayload(event)) {
    if (event.data.transactions?.[0]?.refunded === true) {
      // Refund — enqueue for the givebutter_refund consumer (applyRefund / RPC reverses the
      // payment, dues, add-ons, etc.); do NOT record it as a payment. 500 on enqueue failure
      // so Givebutter retries the webhook rather than dropping the refund (PLA-824).
      const enqueueFailure = await enqueueRefund({ host, orgId, transactionId: event.data.id });
      if (enqueueFailure) {
        await markFailed("Refund enqueue failed");
        return enqueueFailure;
      }
      await markProcessed();
      return new Response(JSON.stringify({ received: true, orgId, event: "transaction.refunded" }), { status: 200 });
    }

    const result = await processGivebutterPayment({ db: dbAdmin }, event, orgId);
    if (result.ambiguousPayer) {
      logWarning("Givebutter payer email matches several profiles; payment recorded unattributed", {
        action: "webhook:givebutter",
        extra: { host, orgId, transactionId: event.data.id },
      });
    }
    if (!result.success) {
      logWarning("Givebutter transaction.succeeded processing did not complete", {
        action: "webhook:givebutter",
        extra: { host, orgId, error: result.error },
      });
      // Non-retryable anomalies (unknown payer, cross-org transaction-id collision, invalid
      // status) are acked; every other failure returns 500 so Givebutter retries.
      if (
        result.error !== PAYER_NOT_FOUND_ERROR &&
        result.error !== PAYMENT_PROCESSOR_ORG_MISMATCH_ERROR &&
        result.error !== INVALID_PAYMENT_STATUS_ERROR &&
        result.error !== INVALID_PAYLOAD_ERROR
      ) {
        await markFailed(result.error ?? "Processing failed");
        return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
      }
    }
    await markProcessed();
    return new Response(JSON.stringify({ received: true, orgId, event: "transaction.succeeded" }), { status: 200 });
  }

  if (isRefundCreatedPayload(event)) {
    try {
      await storeVerifiedRefundEvent(orgId, event);
    } catch (error) {
      await markFailed("Refund inbox write failed");
      logError(error, { action: "webhook:givebutter.refundInbox" });
      return new Response(JSON.stringify({ error: "Refund inbox write failed" }), { status: 500 });
    }
    const enqueueFailure = await enqueueRefund({ host, orgId, transactionId: String(event.data.transaction_id) });
    if (enqueueFailure) {
      await markFailed("Refund enqueue failed");
      return enqueueFailure;
    }
    await markProcessed();
    return new Response(JSON.stringify({ received: true, orgId, event: "refund.created" }), { status: 200 });
  }

  // Unhandled event type — ack so Givebutter doesn't retry an event we deliberately ignore.
  logWarning("Givebutter webhook received for an unhandled event type", {
    action: "webhook:givebutter",
    extra: { host, orgId, event: (event as { event?: unknown })?.event },
  });

  await markProcessed();
  return new Response(JSON.stringify({ received: true, orgId }), { status: 200 });
}
