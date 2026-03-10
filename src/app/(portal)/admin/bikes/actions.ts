"use server";

import { and, eq } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { bikeInventory, bikeRentals } from "@/lib/drizzle/schema/schema";
import { NotFoundError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";

export async function checkoutBike(rentalId: string, bikeInventoryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // Get the rental
      const rental = await db.query.bikeRentals.findFirst({
        where: and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)),
        columns: { memberId: true },
      });

      if (!rental) {
        throw new NotFoundError("Rental");
      }

      // Update the bike inventory to mark as rented
      await db
        .update(bikeInventory)
        .set({
          status: "rented",
          currentRenterId: rental.memberId,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, bikeInventoryId), eq(bikeInventory.orgId, orgId)));

      // Update the rental record
      await db
        .update(bikeRentals)
        .set({
          bikeId: bikeInventoryId,
          status: "checked_out",
          checkedOutAt: new Date().toISOString(),
          checkedOutBy: profileId,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)));

      invalidate.adminBikes();
      track(profileId, EVENTS.BIKE_CHECKED_OUT, { rentalId, bikeInventoryId });
    },
    { action: "checkoutBike" },
  );
}

export async function returnBike(rentalId: string, depositStatus: "refunded" | "forfeited", damageNotes?: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // Get the rental with bike info
      const rental = await db.query.bikeRentals.findFirst({
        where: and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)),
        columns: { bikeId: true },
      });

      if (!rental?.bikeId) {
        throw new NotFoundError("Rental or bike");
      }

      // Update the bike inventory to mark as available
      await db
        .update(bikeInventory)
        .set({
          status: "available",
          currentRenterId: null,
          notes: damageNotes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, rental.bikeId), eq(bikeInventory.orgId, orgId)));

      // Update the rental record
      await db
        .update(bikeRentals)
        .set({
          status: "returned",
          returnedAt: new Date().toISOString(),
          returnedTo: profileId,
          depositStatus,
          damageNotes: damageNotes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)));

      invalidate.adminBikes();
      track(profileId, EVENTS.BIKE_RETURNED, { rentalId, depositStatus });
    },
    { action: "returnBike" },
  );
}

export async function addBikeToInventory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db.insert(bikeInventory).values({
        bikeId: formData.get("bike_id") as string,
        typeId: formData.get("type_id") as string,
        notes: (formData.get("notes") as string) || null,
        orgId,
      });

      invalidate.adminBikes();
    },
    { action: "addBikeToInventory" },
  );
}

export async function updateBikeStatus(bikeId: string, status: string, notes?: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(bikeInventory)
        .set({
          status,
          notes: notes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)));

      invalidate.adminBikes();
    },
    { action: "updateBikeStatus" },
  );
}
