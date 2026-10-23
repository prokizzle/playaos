import type { EmailLog as ApiEmailLog, WebhookLog as ApiWebhookLog, PlayaOSClient } from "@playaos/api-client";

import { createClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Admin audit rows. The `/admin/audit` page and its `AuditTimeline` component
 * already consume the legacy snake_case shape, so the facade's normalized shape
 * matches it — the swap must not rewrite the page (PLA-1189).
 */
export interface AdminEmailLogRow {
  id: string;
  email_type: string;
  subject: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
  user: { name: string } | null;
}

export interface AdminWebhookLogRow {
  id: string;
  provider: string;
  event_type: string;
  processing_status: string | null;
  error_message: string | null;
  created_at: string | null;
}

export interface AuditDomain {
  /** Recent outbound email sends, newest first. */
  listEmailLogs(input?: { limit?: number }): Promise<AdminEmailLogRow[]>;
  /** Recent inbound webhook deliveries, newest first. */
  listWebhookLogs(input?: { limit?: number }): Promise<AdminWebhookLogRow[]>;
}

/** The page shows the last 100 of each; the API caps a page at 100. */
const DEFAULT_LIMIT = 100;

function fromApiEmailLog(row: ApiEmailLog): AdminEmailLogRow {
  return {
    id: row.id,
    email_type: row.emailType,
    subject: row.subject,
    sent_at: row.sentAt,
    opened_at: row.openedAt,
    clicked_at: row.clickedAt,
    user: row.userName ? { name: row.userName } : null,
  };
}

function fromApiWebhookLog(row: ApiWebhookLog): AdminWebhookLogRow {
  return {
    id: row.id,
    provider: row.provider,
    event_type: row.eventType,
    processing_status: row.processingStatus,
    error_message: row.errorMessage,
    created_at: row.createdAt,
  };
}

/** PlayaOS over REST: `GET /audit/email-logs` + `/audit/webhook-logs` (PLA-1338). */
function playaosAudit(getClient: () => PlayaOSClient): AuditDomain {
  return {
    async listEmailLogs(input) {
      const page = await getClient().audit.emailLogs({ limit: input?.limit ?? DEFAULT_LIMIT });
      return page.data.map(fromApiEmailLog);
    },
    async listWebhookLogs(input) {
      const page = await getClient().audit.webhookLogs({ limit: input?.limit ?? DEFAULT_LIMIT });
      return page.data.map(fromApiWebhookLog);
    },
  };
}

/** Legacy: the page's Supabase reads, moved behind the operations. */
function legacyAudit(): AuditDomain {
  return {
    async listEmailLogs(input) {
      const supabase = await createClient();
      const { data } = await supabase
        .from("email_logs")
        .select(
          `
          id,
          email_type,
          subject,
          sent_at,
          opened_at,
          clicked_at,
          user:profiles!email_logs_user_id_fkey(name)
        `,
        )
        .order("sent_at", { ascending: false })
        .limit(input?.limit ?? DEFAULT_LIMIT);

      return (data ?? []).map((row) => ({
        id: row.id,
        email_type: row.email_type,
        subject: row.subject,
        sent_at: row.sent_at,
        opened_at: row.opened_at,
        clicked_at: row.clicked_at,
        user: (Array.isArray(row.user) ? row.user[0] : row.user) as { name: string } | null,
      }));
    },

    async listWebhookLogs(input) {
      const supabase = await createClient();
      const { data } = await supabase
        .from("webhook_logs")
        .select("id, provider, event_type, processing_status, error_message, created_at")
        .order("created_at", { ascending: false })
        .limit(input?.limit ?? DEFAULT_LIMIT);

      return (data ?? []).map((row) => ({
        id: row.id,
        provider: row.provider,
        event_type: row.event_type,
        processing_status: row.processing_status,
        error_message: row.error_message,
        created_at: row.created_at,
      }));
    },
  };
}

export function buildAuditDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("audit"),
): AuditDomain {
  return backend === "playaos" ? playaosAudit(getClient) : legacyAudit();
}
