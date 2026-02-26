import { DEFAULT_EMAIL_FROM, DEFAULT_EMAIL_FROM_NAME } from "@/lib/contracts/emails";
import { logError } from "@/lib/errors/logger";

import { enqueueResend, getResend } from "./resend-client";

const FROM_EMAIL = process.env.EMAIL_FROM || DEFAULT_EMAIL_FROM;
const FROM_NAME = process.env.EMAIL_FROM_NAME || DEFAULT_EMAIL_FROM_NAME;
const REPLY_TO_EMAIL = process.env.BROADCAST_REPLY_TO || "info@wafflecamp.com";

interface Contact {
  email: string;
  firstName: string;
}

/**
 * Create a Resend audience and add contacts to it.
 * Used for bulk import to group imported members before broadcasting.
 */
export async function createAudienceWithContacts(
  audienceName: string,
  contacts: Contact[],
): Promise<{ audienceId: string }> {
  const resend = getResend();

  const { data: audience, error: audienceError } = await enqueueResend(() =>
    resend.audiences.create({
      name: audienceName,
    }),
  );

  if (audienceError || !audience) {
    throw new Error(`Failed to create audience: ${audienceError?.message ?? "unknown error"}`);
  }

  // Add contacts sequentially to avoid rate limits
  for (const contact of contacts) {
    const { error } = await enqueueResend(() =>
      resend.contacts.create({
        audienceId: audience.id,
        email: contact.email,
        firstName: contact.firstName,
      }),
    );

    if (error) {
      logError(error.message, { action: "createAudienceWithContacts", extra: { email: contact.email } });
      // Continue — partial contact adds are OK
    }
  }

  return { audienceId: audience.id };
}

/**
 * Create a Resend broadcast and immediately send it.
 * Target by audienceId or segmentId (exactly one required).
 */
export async function createAndSendBroadcast({
  audienceId,
  segmentId,
  subject,
  html,
}: {
  audienceId?: string;
  segmentId?: string;
  subject: string;
  html: string;
}): Promise<{ broadcastId: string }> {
  if (!audienceId && !segmentId) {
    throw new Error("createAndSendBroadcast: either audienceId or segmentId is required");
  }

  const resend = getResend();

  // Build target — Resend requires exactly one of audienceId or segmentId
  const target = segmentId ? { segmentId } : { audienceId: audienceId as string };

  const { data: broadcast, error: createError } = await enqueueResend(() =>
    resend.broadcasts.create({
      ...target,
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      replyTo: REPLY_TO_EMAIL,
      subject,
      html,
    }),
  );

  if (createError || !broadcast) {
    throw new Error(`Failed to create broadcast: ${createError?.message ?? "unknown error"}`);
  }

  const { error: sendError } = await enqueueResend(() => resend.broadcasts.send(broadcast.id));

  if (sendError) {
    throw new Error(`Failed to send broadcast: ${sendError.message}`);
  }

  return { broadcastId: broadcast.id };
}
