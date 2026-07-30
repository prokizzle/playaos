"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { markNotificationsSeen } from "@playa-os/portal-data/notifications/inbox";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

/**
 * Advance the caller's notification high-water mark to now (PLA-984).
 *
 * Called once from the inbox page after render rather than during it: a server component must
 * not mutate while rendering, and marking seen before paint would also strip the unread styling
 * off the very notifications the member opened the page to read.
 *
 * The profile comes from `requireOrgContext`, never from an argument, so this cannot be used to
 * mark someone else's notifications seen.
 */
export async function markNotificationsSeenAction() {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();
      await markNotificationsSeen({ orgId, profileId });
    },
    { action: "markNotificationsSeenAction" },
  );
}
