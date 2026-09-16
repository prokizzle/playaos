"use server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const BIKE_STATUS_VALUES = ["available", "rented", "maintenance", "retired"] as const;
const bikeStatusSchema = z.enum(BIKE_STATUS_VALUES);

const addBikeSchema = z.object({
  bike_id: z.string().trim().min(1, "Bike ID is required"),
  type_id: z.string().uuid("Bike type is required"),
  notes: z.string().trim().optional().nullable(),
});

const updateBikeStatusSchema = z.object({
  status: bikeStatusSchema,
  notes: z.string().trim().optional().nullable(),
});

export async function checkoutBike(rentalId: string, bikeInventoryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      // Wrap coupled writes in a transaction with state guards so a partial
      // failure (or a concurrent checkout claiming the same bike) cannot
      // leave the bike + rental in inconsistent states.
      await dbAdmin.transaction(async (tx) => {
        const rental = await tx.query.bikeRentals.findFirst({
          where: and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)),
          columns: { memberId: true, status: true },
        });
        if (!rental) throw new NotFoundError("Rental");
        if (rental.status !== "reserved") {
          throw new ConflictError(`Rental is ${rental.status}, cannot check out`);
        }

        // Guard inventory state — only flip to rented if currently available.
        const inventoryUpdate = await tx
          .update(bikeInventory)
          .set({
            status: "rented",
            currentRenterId: rental.memberId,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(bikeInventory.id, bikeInventoryId),
              eq(bikeInventory.orgId, orgId),
              eq(bikeInventory.status, "available"),
            ),
          )
          .returning({ id: bikeInventory.id });
        if (inventoryUpdate.length === 0) {
          throw new ConflictError("Bike is not available for checkout");
        }

        const rentalUpdate = await tx
          .update(bikeRentals)
          .set({
            bikeId: bikeInventoryId,
            status: "checked_out",
            checkedOutAt: new Date().toISOString(),
            checkedOutBy: profileId,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(bikeRentals.id, rentalId),
              eq(bikeRentals.orgId, orgId),
              // Concurrent member cancel can flip reserved → cancelled; require
              // reserved so we don't resurrect a cancel as checked_out.
              eq(bikeRentals.status, "reserved"),
            ),
          )
          .returning({ id: bikeRentals.id });
        if (rentalUpdate.length === 0) {
          throw new ConflictError("Rental is no longer reserved for checkout");
        }
      });

      invalidate.adminBikes();
      track(profileId, EVENTS.BIKE_CHECKED_OUT, { rentalId, bikeInventoryId }).catch(() => undefined);
    },
    { action: "checkoutBike" },
  );
}

export async function returnBike(rentalId: string, depositStatus: "refunded" | "forfeited", damageNotes?: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      await dbAdmin.transaction(async (tx) => {
        const rental = await tx.query.bikeRentals.findFirst({
          where: and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)),
          columns: { bikeId: true, status: true },
        });
        if (!rental?.bikeId) throw new NotFoundError("Rental or bike");
        if (rental.status !== "checked_out") {
          throw new ConflictError(`Rental is ${rental.status}, cannot return`);
        }

        // Guard inventory state — only flip to available if currently rented.
        const inventoryUpdate = await tx
          .update(bikeInventory)
          .set({
            status: "available",
            currentRenterId: null,
            notes: damageNotes || null,
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(bikeInventory.id, rental.bikeId),
              eq(bikeInventory.orgId, orgId),
              eq(bikeInventory.status, "rented"),
            ),
          )
          .returning({ id: bikeInventory.id });
        if (inventoryUpdate.length === 0) {
          throw new ConflictError("Bike is not in rented state");
        }

        await tx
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
      });

      invalidate.adminBikes();
      track(profileId, EVENTS.BIKE_RETURNED, { rentalId, depositStatus }).catch(() => undefined);
    },
    { action: "returnBike" },
  );
}

export async function addBikeToInventory(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const parsed = addBikeSchema.safeParse({
        bike_id: formData.get("bike_id"),
        type_id: formData.get("type_id"),
        notes: formData.get("notes"),
      });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }

      await dbAdmin.insert(bikeInventory).values({
        bikeId: parsed.data.bike_id,
        typeId: parsed.data.type_id,
        notes: parsed.data.notes || null,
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

      const parsed = updateBikeStatusSchema.safeParse({ status, notes });
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join("; "));
      }

      await dbAdmin
        .update(bikeInventory)
        .set({
          status: parsed.data.status,
          notes: parsed.data.notes || null,
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)));

      invalidate.adminBikes();
    },
    { action: "updateBikeStatus" },
  );
}
