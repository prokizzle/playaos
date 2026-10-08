import { dbAdmin } from "@playa-os/db/client";
import {
  emailBroadcastRecipients,
  emailBroadcasts,
  organizations,
  orgIntegrations,
  profiles,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq, sql } from "drizzle-orm";
import { render } from "react-email";
import { Resend } from "resend";
import { z } from "zod";

import type { SegmentKey } from "../contracts/segments";
import { getActiveCampYear } from "../queries/active-year";
import { EmailAdminError } from "./admin-delivery";
import { type EmailRecipientFilter, getEmailRecipients } from "./admin-recipients";
import { getEmailSendProps } from "./email-content";
import { resolveCredentials } from "./providers/resolve";
import { enqueueResend } from "./resend-client";
import { setupResendContactSync, syncAllContacts } from "./resend-contacts";
import { syncTemplatesToResend } from "./sync-templates";
import { BroadcastEmail } from "./templates/broadcast";
import { randomUUID } from "node:crypto";

async function marketingContext(orgId: string) {
  const integration = await dbAdmin.query.orgIntegrations.findFirst({
    where: and(
      eq(orgIntegrations.orgId, orgId),
      eq(orgIntegrations.provider, "resend"),
      eq(orgIntegrations.isActive, true),
    ),
  });
  if (!integration)
    throw new EmailAdminError("validation", "Configure this camp's Resend integration before using marketing email");
  const credentials = await resolveCredentials(integration);
  if (typeof credentials.apiKey !== "string" || !credentials.apiKey)
    throw new EmailAdminError("validation", "Resend integration credentials are missing");
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new EmailAdminError("not_found", "Camp not found");
  const metadata = z
    .object({
      fromAddress: z.string().optional(),
      replyTo: z.string().optional(),
      segmentIds: z.record(z.string(), z.string()).optional(),
    })
    .parse(integration.metadata);
  return { resend: new Resend(credentials.apiKey), integration, org, metadata };
}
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
export async function sendCampBroadcast(
  orgId: string,
  actorProfileId: string,
  input: { subject: string; body: string; filter?: EmailRecipientFilter; segmentKey?: SegmentKey },
) {
  const context = await marketingContext(orgId);
  if (!context.metadata.fromAddress?.trim() || /[\r\n]/.test(context.metadata.fromAddress))
    throw new EmailAdminError("validation", "Configure the camp's verified Resend fromAddress");
  const recipients = input.segmentKey ? [] : await getEmailRecipients(orgId, input.filter ?? {});
  if (!input.segmentKey && !recipients.length)
    throw new EmailAdminError("validation", "No recipients match the filter criteria");
  let segmentId = input.segmentKey ? context.metadata.segmentIds?.[input.segmentKey] : undefined;
  if (input.segmentKey && !segmentId)
    throw new EmailAdminError("validation", `Segment ${input.segmentKey} is not configured; run contact setup first`);
  const id = randomUUID();
  const isHtml = /<[^>]+>/.test(input.body);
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
      year: await getActiveCampYear(orgId),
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
  if (!segmentId) {
    const created = await enqueueResend(() =>
      context.resend.segments.create({ name: `[${context.org.slug}] Broadcast ${id}` }),
    );
    if (created.error || !created.data)
      throw new Error(created.error?.message ?? "Failed to create broadcast audience");
    segmentId = created.data.id;
    for (const recipient of recipients) {
      const existing = await enqueueResend(() => context.resend.contacts.get(recipient.email));
      if (existing.error && existing.error.statusCode !== 404)
        throw new Error(`Failed to read recipient: ${existing.error.message}`);
      if (existing.data) {
        const added = await enqueueResend(() =>
          context.resend.contacts.segments.add({ contactId: existing.data.id, segmentId: segmentId as string }),
        );
        if (added.error) throw new Error(`Failed to prepare recipient: ${added.error.message}`);
      } else {
        const contact = await enqueueResend(() =>
          context.resend.contacts.create({
            email: recipient.email,
            firstName: recipient.name?.split(" ")[0] ?? "",
            segments: [{ id: segmentId as string }],
          }),
        );
        if (contact.error) throw new Error(`Failed to prepare recipient: ${contact.error.message}`);
      }
    }
  }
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
  return { success: true as const, sent: recipients.length, failed: 0, total: recipients.length };
}
export async function campEmailHistory(orgId: string) {
  const year = await getActiveCampYear(orgId);
  const rows = await dbAdmin
    .select({
      id: emailBroadcasts.id,
      subject: emailBroadcasts.subject,
      recipientCount: emailBroadcasts.recipientCount,
      sentAt: emailBroadcasts.sentAt,
      senderName: profiles.name,
    })
    .from(emailBroadcasts)
    .leftJoin(profiles, and(eq(profiles.id, emailBroadcasts.sentBy), eq(profiles.orgId, orgId)))
    .where(and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.year, year)))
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
