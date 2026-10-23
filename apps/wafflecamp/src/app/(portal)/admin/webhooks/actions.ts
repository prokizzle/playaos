"use server";

import { invalidate } from "@/lib/cache";
import { AuthError, ConflictError, NotFoundError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { ADMIN_LEVEL_ROLES, getProfileById } from "@/lib/queries";
import type { WebhookCandidate } from "@/lib/queries/webhook-match";
import { rankCandidatesForWebhook } from "@/lib/queries/webhook-match";
import { createServiceClient } from "@/lib/supabase/server";
import type { GivebutterPayload, GivebutterRefundPayload, GivebutterTicketPayload } from "@/lib/webhooks/givebutter";
import {
  processGivebutterPayment,
  processGivebutterRefundCreated,
  processGivebutterTicket,
} from "@/lib/webhooks/givebutter";

async function requireAdmin(): Promise<ReturnType<typeof createServiceClient>> {
  const user = await requireAuth();
  const admin = createServiceClient();
  const { data: profile } = await getProfileById(admin, user.id, "role, is_developer");
  if (!profile?.role || (!(ADMIN_LEVEL_ROLES as readonly string[]).includes(profile.role) && !profile.is_developer)) {
    throw new AuthError("Admin access required");
  }
  return admin;
}

async function replayWebhookEntry(admin: ReturnType<typeof createServiceClient>, id: string): Promise<void> {
  const { data: log, error: fetchError } = await admin
    .from("webhook_logs")
    .select("id, provider, event_type, payload, processing_status")
    .eq("id", id)
    .single();

  if (fetchError || !log) {
    throw new Error("Webhook log not found");
  }

  if (log.processing_status !== "failed") {
    throw new Error(`Cannot retry webhook with status "${log.processing_status ?? "unknown"}"`);
  }

  if (log.provider === "givebutter") {
    if (log.event_type === "ticket.created") {
      await processGivebutterTicket(log.payload as unknown as GivebutterTicketPayload, JSON.stringify(log.payload), id);
    } else if (log.event_type === "transaction.succeeded") {
      await processGivebutterPayment(log.payload as unknown as GivebutterPayload, JSON.stringify(log.payload), id);
    } else if (log.event_type === "refund.created") {
      await processGivebutterRefundCreated(
        log.payload as unknown as GivebutterRefundPayload,
        JSON.stringify(log.payload),
        id,
      );
    } else {
      throw new Error(`Unsupported event type for replay: ${log.event_type}`);
    }
  } else {
    throw new Error(`Unsupported provider for replay: ${log.provider}`);
  }
}

export async function retryWebhook(id: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).webhooks.retry(id);
        invalidate.adminWebhooks();
        return;
      }
      const admin = await requireAdmin();
      await replayWebhookEntry(admin, id);
      invalidate.adminWebhooks();
    },
    { action: "retryWebhook" },
  );
}

type MatchSelection = { kind: "candidate"; profileId: string } | { kind: "email"; email: string };

export async function matchFailedWebhook(webhookId: string, selection: MatchSelection): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        await (await requirePlayaosAdmin()).webhooks.match(webhookId, selection);
        invalidate.adminWebhooks();
        return;
      }
      const user = await requireAuth();
      const admin = await requireAdmin();

      // Fetch and validate the webhook log
      const { data: log, error: logErr } = await admin
        .from("webhook_logs")
        .select("id, processing_status, payload, provider, event_type")
        .eq("id", webhookId)
        .single();
      if (logErr || !log) throw new NotFoundError("Webhook log");
      if (log.processing_status !== "failed") {
        throw new ConflictError(`Cannot match a webhook with processing_status "${log.processing_status}"`);
      }
      if (log.provider !== "givebutter") {
        throw new ValidationError(`Cannot match webhook from unsupported provider "${log.provider}"`);
      }

      // Resolve the target profile
      let profileId: string;
      let resolvedEmail: string;
      if (selection.kind === "candidate") {
        const { data: profile, error: pErr } = await admin
          .from("profiles")
          .select("id, email, status")
          .eq("id", selection.profileId)
          .single();
        if (pErr || !profile?.email) throw new NotFoundError("Profile");
        if (profile.status !== "active") throw new ValidationError("Selected profile is not active");
        profileId = profile.id;
        resolvedEmail = profile.email;
      } else {
        const email = selection.email.trim().toLowerCase();
        if (!email) throw new ValidationError("Email is required");
        const { data: profile, error: pErr } = await admin
          .from("profiles")
          .select("id, email, status")
          .eq("email", email)
          .single();
        if (pErr || !profile?.email) throw new NotFoundError("Profile by email");
        if (profile.status !== "active") throw new ValidationError("Profile matched by email is not active");
        profileId = profile.id;
        resolvedEmail = profile.email;
      }

      const originalEmail = (log.payload as { data?: { email?: string } } | null)?.data?.email ?? null;

      // Update payload email only — keep processing_status as "failed" so replayWebhookEntry can pick it up
      const { error: updErr } = await admin
        .from("webhook_logs")
        .update({
          payload: {
            ...((log.payload as Record<string, unknown> | null) ?? {}),
            data: {
              ...((log.payload as { data?: Record<string, unknown> } | null)?.data ?? {}),
              email: resolvedEmail,
            },
          },
        })
        .eq("id", webhookId);
      if (updErr) throw new Error(`Failed to update webhook log: ${updErr.message}`);

      await replayWebhookEntry(admin, webhookId);

      const { error: auditErr } = await admin.from("webhook_match_audit").insert({
        webhook_id: webhookId,
        matched_by_user_id: user.id,
        matched_to_profile_id: profileId,
        original_email: originalEmail,
        new_email: resolvedEmail,
      });
      if (auditErr) throw new Error(`Failed to write audit row: ${auditErr.message}`);

      invalidate.adminWebhooks();
    },
    { action: "matchFailedWebhook" },
  );
}

export async function adminRankWebhookCandidates(payer: {
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
}): Promise<WebhookCandidate[]> {
  if (globalBackend() === "playaos") return (await requirePlayaosAdmin()).webhooks.candidates(payer);
  const admin = await requireAdmin();
  return rankCandidatesForWebhook(admin, payer);
}

export async function retryAllFailed(): Promise<Result<{ queued: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      if (globalBackend() === "playaos") {
        const result = await (await requirePlayaosAdmin()).webhooks.retryFailed();
        invalidate.adminWebhooks();
        return result;
      }
      const admin = await requireAdmin();

      const { data: failedLogs, error } = await admin
        .from("webhook_logs")
        .select("id")
        .eq("processing_status", "failed")
        .eq("provider", "givebutter");

      if (error) {
        throw new Error(`Failed to fetch failed webhooks: ${error.message}`);
      }

      let queued = 0;
      let failed = 0;

      for (const log of failedLogs ?? []) {
        try {
          const { error: sendError } = await admin.rpc("givebutter_queue_send", {
            target_queue: "gb_webhook_replay",
            payload: { webhook_log_id: log.id },
          });

          if (sendError) {
            logError(sendError, {
              action: "retryAllFailed.enqueue",
              extra: { webhookLogId: log.id },
            });
            failed++;
          } else {
            queued++;
          }
        } catch (err) {
          logError(err instanceof Error ? err : new Error(String(err)), {
            action: "retryAllFailed.enqueue",
            extra: { webhookLogId: log.id },
          });
          failed++;
        }
      }

      invalidate.adminWebhooks();
      return { queued, failed };
    },
    { action: "retryAllFailed" },
  );
}
