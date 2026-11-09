"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { loadBikeWaiverStatus } from "@playa-os/portal-data/bikes/waiver-scope";
import { reserveEventBike } from "@playa-os/portal-data/bikes/writers";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

/**
 * Reserve a bike in the scope the page rendered (ADR-132). The token is re-authorized, never the
 * event cookie: an archived or unpublished event is refused for members, and `reserveEventBike`
 * checks the event again inside its transaction. On an event the member must take part in it.
 */
export async function reserveBike(scopeToken: string, bikeTypeId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireOrgContext();
      const scope = await resolveRenderedEventScope(
        { orgId, profileId, role },
        scopeToken,
        "mutate_own",
        // Explicit write access: the guard must prove these never open an archived event (ADR-132).
        { ...MEMBER_EVENT_OPTIONS, access: "write" },
      );

      requireUUID(bikeTypeId, "bikeTypeId");
      // A read: the writer locks the member's profile, then the event, then inserts (playa-0i3qp.11.2.49).
      const waiver = await loadBikeWaiverStatus(orgId, profileId, scope);
      await reserveEventBike(orgId, scope, profileId, bikeTypeId, waiver);

      invalidate.memberBikes();
      track(profileId, EVENTS.BIKE_RESERVED, { bikeTypeId });
    },
    { action: "reserveBike" },
  );
}
