import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { getSupabaseUserIdByEmail } from "@playa-os/db/queries";
import { givebutterIntegrations, organizations } from "@playa-os/db/schema";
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
  ATTENDEE_NOT_FOUND_ERROR,
  type GivebutterTicketPayload,
  PAYMENT_ORG_MISMATCH_ERROR,
  processGivebutterTicket,
} from "@playa-os/portal-data/givebutter/processors/process-ticket";
import { createMemberForOrg } from "@playa-os/portal-data/members/admin";
import { provisionMembership } from "@playa-os/portal-data/members/provision";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { verifyGivebutterSignature } from "@playa-os/portal-infra/webhooks/givebutter";
import type { GivebutterRefundPayload } from "@playa-os/queue";
import { enqueue } from "@playa-os/queue";
import { orgOrigin } from "@playa-os/shared";
import { and, eq } from "drizzle-orm";

import { enqueueInviteEmail } from "@/lib/members/invite-email";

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
      const created = await createMemberForOrg({
        db: dbAdmin,
        orgId,
        actorProfileId: "system:givebutter-webhook",
        firstName: "",
        lastName: "",
        email: event.data.email,
        role: "member",
        status: "invite_sent",
      });

      const sendInviteAndReprocess = async (profileId: string) => {
        // The member profile now exists in this org — send the welcome/invite. The invite is about
        // account access, not this ticket's dues line, so it is intentionally sent on member
        // creation and NOT gated on the dues re-process below: best-effort (logged, never 500'd),
        // and a retry won't re-enter this branch (the member already exists), so exactly one invite
        // goes out. Then record the dues line.
        try {
          await enqueueInviteEmail(dbAdmin, {
            orgId,
            profileId,
            email: event.data.email,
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
              profileId,
              error: inviteError instanceof Error ? inviteError.message : "unknown",
            },
          });
        }
        return processGivebutterTicket({ db: dbAdmin }, event, orgId);
      };

      if (created.ok) {
        result = await sendInviteAndReprocess(created.value.profileId);
      } else if (created.code === "conflict") {
        // PLA-826: the email already has a Supabase auth user (multi-camp buyer with no profile in
        // this org). Link the existing auth user instead of creating a duplicate.
        const supabaseUserId = await getSupabaseUserIdByEmail(dbAdmin, event.data.email);
        if (supabaseUserId) {
          try {
            const { profileId } = await provisionMembership(dbAdmin, {
              supabaseUserId,
              email: event.data.email,
              firstName: "",
              lastName: "",
              role: "member",
              status: "invite_sent",
              orgId,
            });
            result = await sendInviteAndReprocess(profileId);
          } catch (provisionError) {
            logWarning("Givebutter conflict: found auth user but linking the profile failed", {
              action: "webhook:givebutter",
              extra: {
                host,
                orgId,
                supabaseUserId,
                error: provisionError instanceof Error ? provisionError.message : "unknown",
              },
            });
            // Transient DB failures during linking must retry — don't ack as attendee-not-found.
            result = { success: false, error: "Failed to link Givebutter attendee to org" };
          }
        } else {
          logWarning("Givebutter ticket attendee unknown and auth user lookup by email failed", {
            action: "webhook:givebutter",
            extra: { host, orgId, email: event.data.email },
          });
        }
      } else {
        logWarning("Givebutter ticket attendee unknown and member auto-create did not succeed", {
          action: "webhook:givebutter",
          extra: { host, orgId, code: created.code, error: created.error },
        });
      }
    }

    if (!result.success) {
      logWarning("Givebutter ticket.created processing did not complete", {
        action: "webhook:givebutter",
        extra: { host, orgId, error: result.error },
      });
      // Non-retryable anomalies are acked with 200: an unknown attendee we couldn't auto-create,
      // or a cross-org transaction-id collision. Every other failure returns 500 so Givebutter retries.
      if (result.error !== ATTENDEE_NOT_FOUND_ERROR && result.error !== PAYMENT_ORG_MISMATCH_ERROR) {
        return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
      }
    }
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
      if (enqueueFailure) return enqueueFailure;
      return new Response(JSON.stringify({ received: true, orgId, event: "transaction.refunded" }), { status: 200 });
    }

    const result = await processGivebutterPayment({ db: dbAdmin }, event, orgId);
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
        return new Response(JSON.stringify({ error: "Processing failed" }), { status: 500 });
      }
    }
    return new Response(JSON.stringify({ received: true, orgId, event: "transaction.succeeded" }), { status: 200 });
  }

  if (isRefundCreatedPayload(event)) {
    const enqueueFailure = await enqueueRefund({ host, orgId, transactionId: String(event.data.transaction_id) });
    if (enqueueFailure) return enqueueFailure;
    return new Response(JSON.stringify({ received: true, orgId, event: "refund.created" }), { status: 200 });
  }

  // Unhandled event type — ack so Givebutter doesn't retry an event we deliberately ignore.
  logWarning("Givebutter webhook received for an unhandled event type", {
    action: "webhook:givebutter",
    extra: { host, orgId, event: (event as { event?: unknown })?.event },
  });

  return new Response(JSON.stringify({ received: true, orgId }), { status: 200 });
}
