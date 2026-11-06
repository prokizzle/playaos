import { dbAdmin } from "@playa-os/db/client";
import { emailBroadcastRecipients, emailBroadcasts, orgIntegrations, profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { broadcastPreparationPayloadSchema, pgmqName } from "@playa-os/queue";
import { and, desc, eq, isNull, or, sql } from "drizzle-orm";
import { render } from "react-email";
import { z } from "zod";

import type { SegmentKey } from "../contracts/segments";
import { isDemoMode } from "../demo-mode";
import { getActiveCampYear } from "../queries/active-year";
import { EmailAdminError } from "./admin-delivery";
import { type EmailAudienceScope, type EmailRecipientFilter, getEmailRecipients } from "./admin-recipients";
import { getEmailSendProps } from "./email-content";
import { marketingContext } from "./marketing-context";
import { enqueueResend } from "./resend-client";
import { setupResendContactSync, syncAllContacts } from "./resend-contacts";
import { syncTemplatesToResend } from "./sync-templates";
import { BroadcastEmail } from "./templates/broadcast";
import { randomUUID } from "node:crypto";

export async function setupEmailContacts(orgId: string) {
  const context = await marketingContext(orgId);
  const result = await setupResendContactSync({ resend: context.resend, prefix: `[${context.org.slug}] ` });
  await dbAdmin
    .update(orgIntegrations)
    .set({
      metadata: sql`coalesce(${orgIntegrations.metadata}, '{}'::jsonb) || ${JSON.stringify({ segmentIds: result.segmentIds })}::jsonb`,
    })
    .where(and(eq(orgIntegrations.orgId, orgId), eq(orgIntegrations.id, context.integration.id)));
  return result;
}
/** A contact sync stops starting Resend calls after this, inside the route budget; resume to finish. */
const CONTACT_SYNC_BUDGET_MS = 45_000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface ContactSyncCursor {
  after: string | null;
  removalDone: boolean;
}

/**
 * Opaque resume token for a partial contact sync: the last processed profile id (or none yet) and
 * whether the stale-removal pass has already finished, so a resumed call does not redo it.
 */
function encodeContactSyncCursor(cursor: ContactSyncCursor): string {
  return Buffer.from(JSON.stringify({ v: 1, ...cursor }), "utf8").toString("base64url");
}
function decodeContactSyncCursor(cursor: string): ContactSyncCursor {
  try {
    const parsed = z
      .object({ v: z.literal(1), after: z.string().regex(UUID_RE).nullable(), removalDone: z.boolean() })
      .parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    return { after: parsed.after, removalDone: parsed.removalDone };
  } catch {
    throw new EmailAdminError("validation", "Invalid contact sync cursor");
  }
}

/**
 * Sync this camp's members into its own Resend account. A run that hits its time limit returns
 * `skipped: true` and a `cursor`; pass that cursor back to continue after the last processed
 * member instead of starting over. A complete run returns `cursor: null`.
 */
export async function syncEmailContacts(orgId: string, options?: { cursor?: string | null }) {
  const resume = options?.cursor ? decodeContactSyncCursor(options.cursor) : { after: null, removalDone: false };
  const context = await marketingContext(orgId);
  const segmentIds = context.metadata.segmentIds ?? {};
  if (!Object.values(segmentIds).some(Boolean))
    throw new EmailAdminError("validation", "Run contact setup before syncing contacts");
  const result = await syncAllContacts({
    orgId,
    resend: context.resend,
    segmentIds,
    deadlineAt: Date.now() + CONTACT_SYNC_BUDGET_MS,
    after: resume.after,
    removalDone: resume.removalDone,
  });
  return {
    synced: result.synced,
    failed: result.failed,
    skipped: result.partial,
    cursor: result.partial
      ? encodeContactSyncCursor({ after: result.resumeAfter, removalDone: result.removalDone })
      : null,
    message: result.partial
      ? `Synced ${result.synced} contacts before the time limit; run the sync again with the returned cursor to continue.`
      : `Synced ${result.synced} contacts${result.failed ? `; ${result.failed} failed` : ""}.`,
  };
}
export async function syncCampEmailTemplates(orgId: string) {
  const context = await marketingContext(orgId);
  return syncTemplatesToResend({ resend: context.resend, prefix: `[${context.org.slug}]`, orgId });
}
const MAX_CUSTOM_BROADCAST_RECIPIENTS = 5_000;

/**
 * Send or queue a camp broadcast. `scope` (ADR-132) picks the audience year or event for the
 * filter and is recorded on the broadcast; without one, the active camp year.
 */
export async function sendCampBroadcast(
  orgId: string,
  actorProfileId: string,
  input: { subject: string; body: string; filter?: EmailRecipientFilter; segmentKey?: SegmentKey },
  scope?: EmailAudienceScope,
) {
  if (isDemoMode()) throw new EmailAdminError("validation", "External email is disabled in demo mode");
  const context = await marketingContext(orgId);
  if (!context.metadata.fromAddress?.trim() || /[\r\n]/.test(context.metadata.fromAddress))
    throw new EmailAdminError("validation", "Configure the camp's verified Resend fromAddress");
  const fromAddress = context.metadata.fromAddress;
  const recipients = input.segmentKey
    ? []
    : await getEmailRecipients(orgId, input.filter ?? {}, MAX_CUSTOM_BROADCAST_RECIPIENTS + 1, scope);
  if (!input.segmentKey && !recipients.length)
    throw new EmailAdminError("validation", "No recipients match the filter criteria");
  if (recipients.length > MAX_CUSTOM_BROADCAST_RECIPIENTS) {
    throw new EmailAdminError(
      "validation",
      "Custom broadcasts support up to 5,000 recipients; use a configured segment for larger audiences",
    );
  }
  const segmentId = input.segmentKey ? context.metadata.segmentIds?.[input.segmentKey] : undefined;
  if (input.segmentKey && !segmentId)
    throw new EmailAdminError("validation", `Segment ${input.segmentKey} is not configured; run contact setup first`);
  const id = randomUUID();
  const isHtml = /<[^>]+>/.test(input.body);
  const year = scope?.year ?? (await getActiveCampYear(orgId));
  const eventId = scope?.eventId ?? null;
  const props = await getEmailSendProps(
    "broadcast",
    { firstName: "{{{FIRST_NAME|Member}}}", subject: input.subject, body: input.body },
    { defaultSubject: input.subject, orgId },
  );
  const html = await render(
    BroadcastEmail({
      firstName: "{{{FIRST_NAME|Member}}}",
      subject: input.subject,
      body: input.body,
      content: props.templateContent,
      baseContent: props.baseContent,
    }),
  );
  if (!input.segmentKey) {
    const payload = broadcastPreparationPayloadSchema.parse({
      type: "broadcast_preparation",
      orgId,
      broadcastId: id,
      retryCount: 0,
    });
    await dbAdmin.transaction(async (tx) => {
      const [readiness] = await tx.execute<{ enabled: boolean }>(
        sql`SELECT public.is_broadcast_preparation_enabled() AS enabled`,
      );
      if (readiness?.enabled !== true) {
        throw new EmailAdminError("validation", "Background broadcast sending is not enabled yet");
      }
      await tx.insert(emailBroadcasts).values({
        id,
        orgId,
        sentBy: actorProfileId,
        subject: input.subject,
        body: isHtml ? "" : input.body,
        bodyHtml: isHtml ? input.body : null,
        filterCriteria: input.filter ?? {},
        filters: input.filter ?? {},
        recipientCount: recipients.length,
        year,
        eventId,
        preparationStatus: "queued",
        preparationData: {
          html,
          text: input.body.replace(/<[^>]+>/g, " "),
          from: fromAddress,
          replyTo: context.metadata.replyTo,
          name: `[${context.org.slug}] ${id}`,
        },
      });
      await tx.insert(emailBroadcastRecipients).values(
        recipients.map((recipient) => ({
          orgId,
          broadcastId: id,
          userId: recipient.id,
          email: recipient.email,
          sentAt: null,
        })),
      );
      await tx.execute(
        sql`select public.pgmq_send(${pgmqName("broadcast_preparation")}, ${JSON.stringify(payload)}::jsonb)`,
      );
    });
    return {
      success: true as const,
      status: "queued" as const,
      broadcastId: id,
      sent: 0,
      failed: 0,
      total: recipients.length,
    };
  }
  await dbAdmin.transaction(async (tx) => {
    await tx.insert(emailBroadcasts).values({
      id,
      orgId,
      sentBy: actorProfileId,
      subject: input.subject,
      body: isHtml ? "" : input.body,
      bodyHtml: isHtml ? input.body : null,
      filterCriteria: input.filter ?? { segmentKey: input.segmentKey },
      filters: input.filter ?? { segmentKey: input.segmentKey },
      recipientCount: recipients.length,
      year,
      eventId,
    });
    if (recipients.length)
      await tx.insert(emailBroadcastRecipients).values(
        recipients.map((recipient) => ({
          orgId,
          broadcastId: id,
          userId: recipient.id,
          email: recipient.email,
          sentAt: null,
        })),
      );
  });
  const broadcast = await enqueueResend(() =>
    context.resend.broadcasts.create({
      name: `[${context.org.slug}] ${id}`,
      segmentId: segmentId as string,
      from: context.metadata.fromAddress as string,
      replyTo: context.metadata.replyTo,
      subject: input.subject,
      html,
      text: input.body.replace(/<[^>]+>/g, " "),
      send: true,
    }),
  );
  if (broadcast.error) throw new Error(`Failed to send broadcast: ${broadcast.error.message}`);
  const sentAt = new Date().toISOString();
  await dbAdmin
    .transaction(async (tx) => {
      await tx
        .update(emailBroadcasts)
        .set({ sentAt })
        .where(and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.id, id)));
      await tx
        .update(emailBroadcastRecipients)
        .set({ sentAt })
        .where(and(eq(emailBroadcastRecipients.orgId, orgId), eq(emailBroadcastRecipients.broadcastId, id)));
    })
    .catch((error) => logError(error, { action: "email.broadcast.acceptedAudit", extra: { orgId, broadcastId: id } }));
  return {
    success: true as const,
    status: "sent" as const,
    broadcastId: id,
    sent: recipients.length,
    failed: 0,
    total: recipients.length,
  };
}
/**
 * Broadcast history for a resolved scope (ADR-132). An event lists its own broadcasts plus the
 * year's unscoped ones (camp-wide segment sends and broadcasts sent before events existed); another
 * event's broadcasts never match. The annual path lists the year's broadcasts. The caller resolves
 * the scope from the request or the configured camp year, never the server clock.
 */
export async function campEmailHistory(orgId: string, scope: EmailAudienceScope) {
  const { year, eventId } = scope;
  const scopeCondition = eventId
    ? or(eq(emailBroadcasts.eventId, eventId), and(isNull(emailBroadcasts.eventId), eq(emailBroadcasts.year, year)))
    : eq(emailBroadcasts.year, year);
  const rows = await dbAdmin
    .select({
      id: emailBroadcasts.id,
      subject: emailBroadcasts.subject,
      recipientCount: emailBroadcasts.recipientCount,
      preparationStatus: emailBroadcasts.preparationStatus,
      preparationError: emailBroadcasts.preparationError,
      sentAt: emailBroadcasts.sentAt,
      senderName: profiles.name,
    })
    .from(emailBroadcasts)
    .leftJoin(profiles, and(eq(profiles.id, emailBroadcasts.sentBy), eq(profiles.orgId, orgId)))
    .where(and(eq(emailBroadcasts.orgId, orgId), scopeCondition))
    .orderBy(desc(emailBroadcasts.sentAt));
  return { broadcasts: rows };
}

export async function hasCampEmailSuperCapability(orgId: string, profileId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, profileId)),
    columns: { role: true, adminRoles: true },
  });
  return profile?.role === "super_admin" || profile?.adminRoles?.includes("super_admin") === true;
}
