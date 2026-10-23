import { getDefaultFrom } from "@/lib/contracts/emails";
import { logError, logInfo, logWarning } from "@/lib/errors/logger";

import { enqueueResend, getResend } from "./resend-client";

const REPLY_TO_EMAIL = process.env.BROADCAST_REPLY_TO || "info@wafflecamp.com";

interface Contact {
  email: string;
  firstName: string;
}

/**
 * Ensure contacts exist in the persistent Resend audience (RESEND_AUDIENCE_ID).
 * Used during bulk import to add newly imported members before broadcasting.
 */
export async function ensureContactsInAudience(contacts: Contact[]): Promise<{ audienceId: string }> {
  const audienceId = process.env.RESEND_AUDIENCE_ID?.trim();
  if (!audienceId) {
    throw new Error("RESEND_AUDIENCE_ID is not configured");
  }

  const resend = getResend();

  // Add contacts sequentially to avoid rate limits (creates or updates)
  for (const contact of contacts) {
    const { error } = await enqueueResend(() =>
      resend.contacts.create({
        audienceId,
        email: contact.email,
        firstName: contact.firstName,
      }),
    );

    if (error) {
      // A per-contact transient Resend failure (e.g. "request could not be resolved" network
      // blip) is non-fatal: adding to the audience is best-effort and the loop continues, so
      // don't page Sentry. Log at warning level (Axiom only). A systemic outage still surfaces
      // via the broadcast-create error in createAndSendBroadcast. See WAFFLES-ADMIN-8A.
      logWarning(error.message, { action: "ensureContactsInAudience", extra: { email: contact.email } });
      // Continue — partial contact adds are OK
    }
  }

  return { audienceId };
}

/**
 * Create a Resend broadcast and immediately send it.
 * Requires a segmentId (Resend migrated from audiences to segments).
 * For backward compat, callers may still pass audienceId — it will be mapped to segmentId.
 */
export async function createAndSendBroadcast({
  name,
  audienceId,
  segmentId,
  subject,
  html,
  text,
}: {
  name: string;
  audienceId?: string;
  segmentId?: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<{ broadcastId: string }> {
  // Resend renamed audiences → segments; map audienceId to segmentId
  // Trim to guard against env vars with trailing whitespace/newlines
  const resolvedSegmentId = (segmentId || audienceId)?.trim();
  if (!resolvedSegmentId) {
    throw new Error("createAndSendBroadcast: either segmentId or audienceId is required");
  }

  const resend = getResend();

  // Always use segmentId (the current API parameter)
  const target = { segmentId: resolvedSegmentId };

  // Resend Broadcasts API requires a plain-text body.
  // Use provided text or generate a simple fallback from the HTML.
  const plainText =
    text ||
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .trim();

  const createPayload = {
    name,
    ...target,
    from: getDefaultFrom(),
    replyTo: REPLY_TO_EMAIL,
    subject,
    html,
    text: plainText,
    send: true as const,
  };

  logInfo("Creating broadcast", {
    action: "createAndSendBroadcast",
    extra: {
      name: createPayload.name,
      segmentId: createPayload.segmentId,
      from: createPayload.from,
      replyTo: createPayload.replyTo,
      subject: createPayload.subject,
      htmlLength: html.length,
      textLength: plainText.length,
    },
  });

  const { data: broadcast, error: createError } = await enqueueResend(() => resend.broadcasts.create(createPayload));

  if (createError || !broadcast) {
    logError(`Broadcast create failed`, {
      action: "createAndSendBroadcast",
      extra: {
        errorMessage: createError?.message,
        errorName: createError?.name,
        hasData: !!broadcast,
        from: createPayload.from,
        segmentId: createPayload.segmentId,
      },
    });
    throw new Error(`Failed to create broadcast: ${createError?.message ?? "unknown error"}`);
  }

  return { broadcastId: broadcast.id };
}
