"use server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeRentals, bikeTypes } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, notInArray } from "drizzle-orm";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { loadBikeWaiverStatus } from "./waiver-scope";

/**
 * Reserve a bike in the scope the page rendered (ADR-132). The token is re-authorized, never the
 * event cookie: an archived or unpublished event is refused for members.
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

      // Get bike type details for deposit amount
      const bikeType = await dbAdmin.query.bikeTypes.findFirst({
        where: and(eq(bikeTypes.id, bikeTypeId), eq(bikeTypes.orgId, orgId)),
        columns: { depositAmount: true },
      });

      if (!bikeType) {
        throw new NotFoundError("Bike type");
      }

      // Check if the member already has an active rental in this scope
      const existingRental = await dbAdmin.query.bikeRentals.findFirst({
        where: and(
          eq(bikeRentals.memberId, profileId),
          bikeRentalScopeCondition(orgId, scope),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
          eq(bikeRentals.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existingRental) {
        throw new ConflictError("You already have an active bike reservation");
      }

      const waiver = await loadBikeWaiverStatus(orgId, profileId, scope);

      await dbAdmin.insert(bikeRentals).values({
        memberId: profileId,
        typeId: bikeTypeId,
        eventId: scope.kind === "event" ? scope.event.id : null,
        year: scope.year,
        status: waiver.signed ? "pending_payment" : "pending_waiver",
        depositAmount: bikeType.depositAmount,
        waiverSignedAt: waiver.signed ? new Date().toISOString() : null,
        waiverDocumentId: waiver.signed ? waiver.documentId : null,
        orgId,
      });

      invalidate.memberBikes();
      track(profileId, EVENTS.BIKE_RESERVED, { bikeTypeId });
    },
    { action: "reserveBike" },
  );
}
