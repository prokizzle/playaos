import "server-only";

import { dbAdmin } from "@playa-os/db/client";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { isDemoMode } from "../../demo-mode";
import { insertEmailLogWithRetry } from "../insert-email-log";
import type { SendEmailResult } from "../providers/types";
import { getConfiguredReplySender } from "./sender";
import { EmailConfigurationError } from "./types";

const deliverySchema = z.object({
  messageId: z.string().uuid(),
  interviewerId: z.string().uuid(),
  integrationId: z.string().uuid(),
  provider: z.enum(["ses", "resend"]).nullable(),
  status: z.enum(["pending", "dispatching", "sent", "uncertain", "blocked", "none"]),
  attempts: z.number().int().nonnegative(),
  sendBefore: z.string().datetime(),
  attemptedAt: z.string().datetime().optional(),
  senderFingerprint: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  retryMode: z.enum(["provider-key", "send-once"]).nullable(),
  nextAttemptAt: z.string().datetime().optional(),
  providerMessageId: z.string().optional(),
});
type Delivery = z.infer<typeof deliverySchema>;
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

async function finish(orgId: string, id: string, delivery: Delivery, status: Delivery["status"]) {
  await dbAdmin.execute(sql`update public.webhook_logs set payload=jsonb_set(payload,'{replyDelivery}',${JSON.stringify({ ...delivery, status })}::jsonb)
    where id=${id}::uuid and org_id=${orgId}::uuid
      and payload->'replyDelivery'->>'status'='dispatching'
      and payload->'replyDelivery'->>'attemptedAt'=${delivery.attemptedAt ?? ""}`);
}

/** Durable intent before provider I/O. Non-idempotent providers never retry an uncertain send. */
export async function forwardApplicationReply(orgId: string, id: string, deadlineAt = Number.POSITIVE_INFINITY) {
  if (isDemoMode()) return { sent: false };
  if (Date.now() >= deadlineAt) return { sent: false };
  const reserved = await dbAdmin.transaction(async (tx) => {
    if (Date.now() >= deadlineAt) return null;
    const rows = await tx.execute<{ payload: unknown }>(sql`select payload from public.webhook_logs
      where id=${id}::uuid and org_id=${orgId}::uuid and event_type='application.reply.received'
      and processing_status='processed' for update`);
    const parsed = z.object({ replyDelivery: deliverySchema }).safeParse(rows[0]?.payload);
    if (!parsed.success) return null;
    const delivery = parsed.data.replyDelivery;
    if (!["pending", "dispatching"].includes(delivery.status)) return null;
    const now = Date.now();
    if (delivery.status === "dispatching" && delivery.attemptedAt && now - Date.parse(delivery.attemptedAt) < 60_000)
      return null;
    if (
      (delivery.status === "dispatching" && delivery.retryMode === "send-once") ||
      now >= Date.parse(delivery.sendBefore) ||
      delivery.attempts >= 3
    ) {
      await tx.execute(
        sql`update public.webhook_logs set payload=jsonb_set(payload,'{replyDelivery,status}','"uncertain"'::jsonb) where id=${id}::uuid and org_id=${orgId}::uuid`,
      );
      return null;
    }
    const sender = await getConfiguredReplySender(orgId, delivery.integrationId, tx);
    if (
      (delivery.provider !== null && sender.provider.name !== delivery.provider) ||
      (delivery.senderFingerprint !== null && sender.fingerprint !== delivery.senderFingerprint)
    )
      throw new EmailConfigurationError("Forwarding provider changed; reconcile the pinned delivery");
    const retryMode = sender.provider.idempotencyWindowMs ? "provider-key" : "send-once";
    if (delivery.retryMode !== null && retryMode !== delivery.retryMode)
      throw new EmailConfigurationError("Forwarding provider capabilities changed");
    const provider = z.enum(["ses", "resend"]).parse(sender.provider.name);
    const messages = await tx.execute<{ body: string; subject: string; from_email: string; email: string }>(sql`
      select m.body,m.subject,m.from_email,p.email from public.application_messages m
      join public.profiles p on p.id=${delivery.interviewerId}::uuid and p.org_id=m.org_id
      where m.id=${delivery.messageId}::uuid and m.org_id=${orgId}::uuid and p.status in ('active','approved') and p.role in ('admin','super_admin')`);
    const message = messages[0];
    if (!message || !z.string().email().safeParse(message.email).success)
      throw new EmailConfigurationError("Forwarding recipient unavailable");
    const mailbox = /^(?:[^<>\r\n]*<([^<>\r\n]+)>|([^<>\r\n]+))$/.exec(message.from_email.trim());
    const parsedReplyTo = z
      .string()
      .email()
      .safeParse((mailbox?.[1] ?? mailbox?.[2] ?? "").trim());
    if (!parsedReplyTo.success) throw new EmailConfigurationError("Forwarding sender is unavailable");
    const replyTo = parsedReplyTo.data;
    if (Date.now() >= deadlineAt) return null;
    const next: Delivery = {
      ...delivery,
      provider,
      retryMode,
      senderFingerprint: sender.fingerprint,
      status: "dispatching",
      attemptedAt: new Date(now).toISOString(),
      attempts: delivery.attempts + 1,
    };
    await tx.execute(
      sql`update public.webhook_logs set payload=jsonb_set(payload,'{replyDelivery}',${JSON.stringify(next)}::jsonb) where id=${id}::uuid and org_id=${orgId}::uuid`,
    );
    return { delivery: next, previous: delivery, sender, message, replyTo };
  });
  if (!reserved) return { sent: false };
  const { delivery, sender, message, replyTo } = reserved;
  if (Date.now() >= deadlineAt) {
    await dbAdmin.execute(sql`update public.webhook_logs set payload=jsonb_set(payload,'{replyDelivery}',${JSON.stringify(reserved.previous)}::jsonb)
      where id=${id}::uuid and org_id=${orgId}::uuid and payload->'replyDelivery'->>'status'='dispatching'
      and payload->'replyDelivery'->>'attemptedAt'=${delivery.attemptedAt ?? ""}`);
    return { sent: false };
  }
  let accepted: SendEmailResult;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    try {
      accepted = await Promise.race([
        sender.provider.sendEmail({
          from: sender.from,
          to: message.email,
          subject: `Applicant reply: ${message.subject}`,
          html: `<p>Applicant reply from ${escapeHtml(message.from_email)}</p><pre>${escapeHtml(message.body)}</pre>`,
          replyTo,
          signal: controller.signal,
          ...(delivery.retryMode === "provider-key" ? { idempotencyKey: `application-reply/${id}` } : {}),
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("Forwarding acceptance is uncertain"));
          }, 20_000);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    if (delivery.retryMode === "send-once") await finish(orgId, id, delivery, "uncertain");
    // Resend can retry the same pinned key after the lease expires, inside the original deadline.
    return { sent: false };
  }
  const completed = { ...delivery, ...(accepted.id ? { providerMessageId: accepted.id } : {}) };
  await finish(orgId, id, completed, "sent");
  try {
    await insertEmailLogWithRetry({
      id,
      orgId,
      userId: delivery.interviewerId,
      emailType: "interview_reply_forward",
      subject: `Applicant reply: ${message.subject}`,
      ...(delivery.provider === "ses"
        ? { sesMessageId: accepted.id ?? null }
        : { providerMessageId: accepted.id ?? null }),
    });
  } catch {
    logWarning("Reply accepted but delivery log could not be recorded", {
      action: "email:reply:log",
      extra: { orgId, receiptId: id },
    });
  }
  return { sent: true };
}

/** Existing machine-only Node job runner owns invocation leases; ships without a schedule. */
export async function processApplicationReplyForwards({ deadlineAt }: { deadlineAt: number }) {
  const candidates = await dbAdmin.execute<{ id: string; org_id: string }>(sql`select id,org_id from public.webhook_logs
    where event_type='application.reply.received' and processing_status='processed'
    and payload->'replyDelivery'->>'status' in ('pending','dispatching')
    and coalesce((payload->'replyDelivery'->>'nextAttemptAt')::timestamptz,'-infinity'::timestamptz)<=now()
    order by created_at limit 20`);
  let sent = 0,
    attempted = 0,
    failed = 0;
  for (const candidate of candidates) {
    if (Date.now() >= deadlineAt) break;
    try {
      const result = await forwardApplicationReply(candidate.org_id, candidate.id, deadlineAt);
      if (result.sent) sent++;
    } catch (error) {
      failed++;
      if (error instanceof EmailConfigurationError) {
        await dbAdmin.execute(sql`update public.webhook_logs
          set error_message='Forwarding configuration or recipient is unavailable; repair before dispatch',
          payload=jsonb_set(payload,'{replyDelivery,status}',case when payload->'replyDelivery'->>'status'='pending' then '"blocked"'::jsonb else '"uncertain"'::jsonb end)
          where id=${candidate.id}::uuid and org_id=${candidate.org_id}::uuid
            and payload->'replyDelivery'->>'status' in ('pending','dispatching')`);
      } else {
        // No send is started by a failed reservation. Preserve any existing send-once marker.
        const retryAt = new Date(Date.now() + 60_000).toISOString();
        await dbAdmin.execute(sql`update public.webhook_logs
          set error_message='Transient forwarding preparation failure; retry scheduled',
          payload=jsonb_set(payload,'{replyDelivery,nextAttemptAt}',${JSON.stringify(retryAt)}::jsonb)
          where id=${candidate.id}::uuid and org_id=${candidate.org_id}::uuid
            and payload->'replyDelivery'->>'status' in ('pending','dispatching')`);
      }
    }
    attempted++;
  }
  const remaining = await dbAdmin.execute<{ uncertain: number; blocked: number; pending: number }>(sql`select
    count(*) filter(where payload->'replyDelivery'->>'status'='uncertain')::integer as uncertain,
    count(*) filter(where payload->'replyDelivery'->>'status'='blocked')::integer as blocked,
    count(*) filter(where payload->'replyDelivery'->>'status' in ('pending','dispatching'))::integer as pending
    from public.webhook_logs where event_type='application.reply.received'`);
  return {
    attempted,
    sent,
    failed,
    uncertain: remaining[0]?.uncertain ?? 0,
    blocked: remaining[0]?.blocked ?? 0,
    moreDue: (remaining[0]?.pending ?? 0) > 0,
  };
}
