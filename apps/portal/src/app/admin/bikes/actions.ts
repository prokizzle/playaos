"use server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { checkoutBikeRental } from "@playa-os/portal-data/bikes/writers";
import { requireUUID } from "@playa-os/portal-data/contracts";
import { AdminBikeError } from "@playa-os/portal-data/members/admin-bike-error";
import { bikeRentalScopeCondition } from "@playa-os/portal-data/members/bike-rental-scope";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ActionError, ConflictError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

const BIKE_STATUS_VALUES = ["available", "rented", "maintenance", "retired"] as const;
const bikeStatusSchema = z.enum(BIKE_STATUS_VALUES);

const addBikeSchema = z.object({
  bike_id: z.string().trim().min(1, "Bike ID is required"),
  type_id: z.string().uuid("Bike type is required"),
  notes: z.string().trim().optional().nullable(),
});

/** The bike writer's errors as the portal's, so `withErrorHandling` returns their message. */
function toPortalError(err: unknown): unknown {
  if (!(err instanceof AdminBikeError)) return err;
  if (err.code === "not_found") return new ActionError(err.message, "NOT_FOUND");
  if (err.code === "conflict") return new ConflictError(err.message);
  return new ValidationError(err.message);
}

const updateBikeStatusSchema = z.object({
  status: bikeStatusSchema,
  notes: z.string().trim().optional().nullable(),
});

/**
 * Check a reserved rental out to a bike. `scopeToken` is the scope the page rendered (ADR-132): the
 * rental must belong to it, so a token for event A cannot check out event B's rental by id. Default
 * write access refuses an archived event, and `checkoutBikeRental` checks the event again inside its
 * transaction.
 */
export async function checkoutBike(scopeToken: unknown, rentalId: string, bikeInventoryId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
      );
      requireUUID(rentalId, "rentalId");
      requireUUID(bikeInventoryId, "bikeInventoryId");
      try {
        await checkoutBikeRental(orgId, { actorId: profileId, rentalId, bikeInventoryId, scope });
      } catch (err) {
        throw toPortalError(err);
      }

      invalidate.adminBikes();
      track(profileId, EVENTS.BIKE_CHECKED_OUT, { rentalId, bikeInventoryId }).catch(() => undefined);
    },
    { action: "checkoutBike" },
  );
}

/** Return a checked-out bike and settle its deposit, for a rental in the rendered scope (ADR-132). */
export async function returnBike(
  scopeToken: unknown,
  rentalId: string,
  depositStatus: "refunded" | "forfeited",
  damageNotes?: string,
) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
        // Reconciliation: returns and deposit refunds happen after the event ends; allowed on archived events (playa-0i3qp.11.2.32 decisions).
        { access: "read" },
      );
      const inScope = bikeRentalScopeCondition(orgId, scope);

      await dbAdmin.transaction(async (tx) => {
        // The rental first, then the bike: checkout locks in that order, so a return that updated the bike
        // first would deadlock with a checkout of the same rental (event-row-lock-order.md).
        const [rental] = await tx
          .select({ bikeId: bikeRentals.bikeId, status: bikeRentals.status })
          .from(bikeRentals)
          .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId), inScope))
          .limit(1)
          .for("no key update");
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
          .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId), inScope));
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
