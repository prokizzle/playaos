import { dbAdmin } from "@playa-os/db/client";
import { notificationLog } from "@playa-os/db/schema";
import { logWarning } from "@playa-os/portal-infra/errors/logger";

/**
 * Categories whose push notifications should also trigger an in-app
 * toast for all online admins via the notification_log table.
 */
const ADMIN_BROADCAST_CATEGORIES = new Set<string>([
  "application_received",
  "new_applicant_notification",
  "member_logistics_notification",
  "interviewer_assigned",
  "interview_notification",
  "interview_cancellation_notification",
  "admin_broadcast",
  "payment_confirmation",
]);

/** Derive which role channel should receive the in-app toast. */
export function getBroadcastRole(category: string, explicitRole?: string): "admin" | "member" | null {
  if (explicitRole === "admin") return "admin";
  if (explicitRole === "member") return "member";
  if (ADMIN_BROADCAST_CATEGORIES.has(category)) return "admin";
  return null;
}

/** Default page links per notification category. */
const CATEGORY_LINKS: Record<string, string> = {
  application_received: "/admin/applications",
  new_applicant_notification: "/admin/applications",
  member_logistics_notification: "/admin/members",
  interviewer_assigned: "/admin/applications",
  interview_notification: "/admin/applications",
  interview_cancellation_notification: "/admin/applications",
  payment_confirmation: "/admin/payments",
  admin_broadcast: "/admin/dashboard",
};

export function getLinkForCategory(category: string): string | undefined {
  return CATEGORY_LINKS[category];
}

interface BroadcastOptions {
  role: "admin" | "member";
  title: string;
  body: string;
  category: string;
  link?: string;
  orgId?: string;
}

/**
 * Insert an in-app notification into the notification_log table.
 * The polling endpoint picks these up and delivers them to online users.
 *
 * Fire-and-forget: never throws — a failed insert is logged and swallowed so a notification
 * delivery problem can't break the caller's primary operation.
 *
 * Note: When called from sendPush, the notification is already logged
 * via Supabase client insert. This function provides an additional
 * direct-to-DB path for callers that have orgId available.
 */
export async function broadcastNotification(options: BroadcastOptions): Promise<void> {
  try {
    if (!options.orgId) return;

    await dbAdmin.insert(notificationLog).values({
      userIds: [],
      title: options.title,
      body: options.body,
      category: options.category,
      data: { link: options.link, role: options.role },
      status: "sent",
      sentAt: new Date().toISOString(),
      orgId: options.orgId,
    });
  } catch (err) {
    const error =
      err instanceof Error ? { name: err.name, message: err.message, stack: err.stack } : { message: String(err) };
    logWarning("broadcastNotification failed", {
      action: "broadcastNotification",
      extra: { role: options.role, category: options.category, error },
    });
  }
}
