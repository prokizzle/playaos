"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  type ApplicationActivityItem,
  ApplicationMessagingError,
  getApplicationActivityForOrg,
  sendApplicationMessageForOrg,
} from "@playa-os/portal-data/applications/messaging";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod";

// The same limits as POST /api/v1/applications/{id}/messages.
const MessageInput = z.object({
  subject: z.string().trim().min(1, "Subject is required").max(500, "Subject is too long"),
  body: z.string().trim().min(1, "Message is required").max(100000, "Message is too long"),
});

export type SendApplicationMessageResult =
  | { success: true }
  | { success?: undefined; error: string; code?: "EVENT_READ_ONLY" };

/**
 * Sends a message to the applicant through the shared writer the API also uses. Application
 * messages first went to a third-party service (386870d12) and came back as a first-party send
 * in the waffles cutover (cabf1f378); this action was left on the old stub (playa-0i3qp.11.79).
 */
export async function sendApplicationMessage(
  applicationId: string,
  subject: string,
  body: string,
): Promise<SendApplicationMessageResult> {
  const { orgId, profileId } = await requireAdminContext();
  const parsed = MessageInput.safeParse({ subject, body });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid message" };

  try {
    await sendApplicationMessageForOrg({ orgId, applicationId, actorProfileId: profileId, ...parsed.data });
  } catch (err) {
    if (err instanceof EventReadOnlyError) return { error: err.message, code: "EVENT_READ_ONLY" };
    if (err instanceof ApplicationMessagingError) return { error: err.message };
    logError(err, { action: "sendApplicationMessage", extra: { orgId, applicationId } });
    return { error: "The message could not be sent. Try again." };
  }
  invalidate.adminApplicationDetail(applicationId);
  return { success: true };
}

export type ActivityItem = {
  id: string;
  type: "audit" | "message";
  timestamp: string;
  action?: string;
  details?: Record<string, unknown>;
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  from_email?: string;
  actor_name?: string;
};

function toActivityItem({ fromEmail, actorName, ...rest }: ApplicationActivityItem): ActivityItem {
  return { ...rest, from_email: fromEmail, actor_name: actorName };
}

export interface ApplicationActivity {
  items: ActivityItem[];
  /** True when the feed could not be read, so the page says so instead of showing "No activity yet." */
  loadError: boolean;
}

/**
 * The application's audit log and messages, newest first, from the shared reader the API also uses
 * (playa-0i3qp.11.82). The feed is secondary on the detail page, so a read failure is logged and
 * reported as `loadError` rather than failing the page.
 */
export async function getApplicationActivity(applicationId: string): Promise<ApplicationActivity> {
  const { orgId } = await requireAdminContext();
  try {
    return { items: (await getApplicationActivityForOrg(orgId, applicationId)).map(toActivityItem), loadError: false };
  } catch (err) {
    // The page renders notFound() itself for an application outside the org.
    if (err instanceof ApplicationMessagingError && err.code === "not_found") return { items: [], loadError: false };
    logError(err, { action: "getApplicationActivity", extra: { orgId, applicationId } });
    return { items: [], loadError: true };
  }
}
