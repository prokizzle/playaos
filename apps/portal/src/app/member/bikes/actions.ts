"use server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeRentals, bikeTypes, documentSignatures, documents } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { assertValidRentalStatusTransition, type RentalStatus } from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, notInArray } from "drizzle-orm";

export async function reserveBike(bikeTypeId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      // Get bike type details for deposit amount
      const bikeType = await dbAdmin.query.bikeTypes.findFirst({
        where: and(eq(bikeTypes.id, bikeTypeId), eq(bikeTypes.orgId, orgId)),
        columns: { depositAmount: true },
      });

      if (!bikeType) {
        throw new NotFoundError("Bike type");
      }

      // Check if user already has an active rental
      const existingRental = await dbAdmin.query.bikeRentals.findFirst({
        where: and(
          eq(bikeRentals.memberId, userId),
          eq(bikeRentals.year, new Date().getFullYear()),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
          eq(bikeRentals.orgId, orgId),
        ),
        columns: { id: true },
      });

      if (existingRental) {
        throw new ConflictError("You already have an active bike reservation");
      }

      // Check if user has signed the bike waiver
      const waiverDoc = await dbAdmin.query.documents.findFirst({
        where: and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
        columns: { id: true },
      });

      let waiverSigned = false;
      let waiverDocId: string | null = null;

      if (waiverDoc) {
        const signature = await dbAdmin.query.documentSignatures.findFirst({
          where: and(
            eq(documentSignatures.documentId, waiverDoc.id),
            eq(documentSignatures.userId, userId),
            eq(documentSignatures.orgId, orgId),
          ),
          columns: { id: true },
        });

        waiverSigned = !!signature;
        waiverDocId = waiverDoc.id;
      }

      await dbAdmin.insert(bikeRentals).values({
        memberId: userId,
        typeId: bikeTypeId,
        year: new Date().getFullYear(),
        status: waiverSigned ? "pending_payment" : "pending_waiver",
        depositAmount: bikeType.depositAmount,
        waiverSignedAt: waiverSigned ? new Date().toISOString() : null,
        waiverDocumentId: waiverSigned ? waiverDocId : null,
        orgId,
      });

      invalidate.memberBikes();
      track(userId, EVENTS.BIKE_RESERVED, { bikeTypeId });
    },
    { action: "reserveBike" },
  );
}

export async function cancelBikeRental(rentalId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireOrgContext();

      const rental = await dbAdmin.query.bikeRentals.findFirst({
        where: and(eq(bikeRentals.id, rentalId), eq(bikeRentals.memberId, userId), eq(bikeRentals.orgId, orgId)),
        columns: { status: true },
      });
      if (!rental) throw new NotFoundError("Bike rental");

      assertValidRentalStatusTransition(rental.status as RentalStatus, "cancelled");

      await dbAdmin
        .update(bikeRentals)
        .set({ status: "cancelled" })
        .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.memberId, userId), eq(bikeRentals.orgId, orgId)));

      invalidate.memberBikes();
    },
    { action: "cancelBikeRental" },
  );
}
