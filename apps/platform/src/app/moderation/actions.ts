"use server";

import { moderateListing } from "@playa-os/db";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePlatformStaff } from "@/lib/platform-auth";

export type ModerateResult = { ok: true } | { ok: false; error: string };

/**
 * Resolve a flagged public listing from the moderation queue (PLA-869). Staff-only; `restore` returns
 * a hidden listing to active (clearing its flags), `remove` marks it removed.
 */
export async function moderateAction(listingId: string, action: "restore" | "remove"): Promise<ModerateResult> {
  await requirePlatformStaff();
  try {
    const changed = await moderateListing(listingId, action);
    if (!changed) {
      return { ok: false, error: "Listing not found or already resolved." };
    }
    invalidate.moderationQueue();
    return { ok: true };
  } catch (err) {
    logError(err, { action: "moderateAction", extra: { listingId, moderation: action } });
    return { ok: false, error: "Moderation action failed. Please try again." };
  }
}
