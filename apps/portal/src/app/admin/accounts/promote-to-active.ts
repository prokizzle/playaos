"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { promoteToActive as promoteCampProfiles } from "@playa-os/portal-data/members/accounts-promote-to-active";
import { invalidate } from "@playa-os/portal-infra/cache";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

/**
 * Approves each profile's application in the rendered scope, then marks it active, atomically.
 *
 * The token is the scope the accounts page was rendered for (ADR-132), re-authorized here rather
 * than re-read from the event cookie or the active year.
 */
export async function promoteToActive(scopeToken: unknown, profileIds: string[]): Promise<{ promoted: number }> {
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included.
  const scope = await resolveRenderedEventScope(
    delegatedScopeActor({ orgId, profileId, role }, true),
    scopeToken,
    "manage",
    {},
  );
  const result = await promoteCampProfiles(
    orgId,
    profileIds,
    scope.kind === "event" ? { eventId: scope.event.id, year: scope.year } : { year: scope.year },
  );
  invalidate.adminProfiles();
  invalidate.adminAccounts();
  return result;
}
