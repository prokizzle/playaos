"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import {
  INVALID_TIER,
  type MemberDuesScope,
  selectMemberDuesTier,
} from "@playa-os/portal-data/dues/select-member-tier";
import { invalidate } from "@playa-os/portal-infra/cache";
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

import type { DuesTier } from "@/lib/content";
import { resolveSubmittedDuesScope } from "@/lib/submitted-dues-scope";

import { SAVE_FAILED, STALE_DUES_SCOPE, TIER_UNAVAILABLE } from "./save-dues-tier-messages";

interface SaveDuesTierResult {
  success?: true;
  error?: string;
}

/** The helper's refusals as the form's error text; anything unexpected is logged. */
function saveError(error: unknown): string {
  if (error instanceof ValidationError) return error.message === INVALID_TIER ? TIER_UNAVAILABLE : error.message;
  if (error instanceof EventReadOnlyError) return error.message;
  if (error instanceof NotFoundError) return STALE_DUES_SCOPE;
  logError(error, { action: "saveDuesTier" });
  return SAVE_FAILED;
}

/**
 * `token` is the page's `eventScopeToken(scope)`: an event id or `annual:<year>`, the year the form
 * rendered (ADR-129, ADR-132). It is re-authorized by resolveSubmittedDuesScope, never re-read
 * from the request's event selection, so another tab picking an event does not reject a valid
 * annual form. An annual year that is no longer the configured camp year, or an event the member
 * can no longer use, is refused as stale with no write. The choice goes through
 * `selectMemberDuesTier`, which checks participation, eligibility and the event's lifecycle under
 * the dues lock order.
 */
export async function saveDuesTier(token: string, tier: DuesTier): Promise<SaveDuesTierResult> {
  const { orgId, profileId, role } = await requireOrgContext();

  let scope: MemberDuesScope | null;
  try {
    scope = await resolveSubmittedDuesScope({ orgId, profileId, role }, token);
  } catch (error) {
    if (error instanceof EventReadOnlyError) return { error: error.message };
    logError(error, { action: "saveDuesTier:scope" });
    return { error: STALE_DUES_SCOPE };
  }
  if (!scope) return { error: STALE_DUES_SCOPE };

  try {
    await selectMemberDuesTier(orgId, profileId, scope, tier);
  } catch (error) {
    return { error: saveError(error) };
  }

  invalidate.memberPayDues();
  track(profileId, EVENTS.DUES_TIER_SELECTED, { tier });
  return { success: true };
}
