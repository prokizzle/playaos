import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes } from "@playa-os/db/schema/bikes";
import { and, eq } from "drizzle-orm";

import { checkoutBikeRental } from "../bikes/writers";
import {
  assertReturnPreconditions,
  assertValidBikeStatus,
  assertValidBikeStatusTransition,
  assertValidRentalStatus,
  assertValidRentalStatusTransition,
  type BikeStatus,
  type RentalStatus,
} from "../contracts/inventory";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { AdminBikeError } from "./admin-bike-error";
import { nudgeBikeInterest, sendBikeBookingLink } from "./admin-bike-notifications";

export type AdminBikeOperation =
  | { action: "checkout"; rentalId: string; bikeInventoryId: string }
  | { action: "return"; rentalId: string; depositStatus: "refunded" | "forfeited"; damageNotes?: string }
  | { action: "add"; bikeId: string; typeId: string; notes?: string }
  | { action: "mark_paid"; rentalId: string; confirmationNumber: string }
  | { action: "bike_status"; bikeId: string; status: BikeStatus; notes?: string }
  | { action: "rental_status"; rentalId: string; status: RentalStatus }
  | { action: "nudge_interest" }
  | { action: "booking_link"; memberId: string };
export interface AdminBikeOperationResult {
  success: true;
  sent?: number;
  failed?: number;
}
export { AdminBikeError } from "./admin-bike-error";

export async function runAdminBikeOperation(
  orgId: string,
  actorId: string,
  input: AdminBikeOperation,
): Promise<AdminBikeOperationResult> {
  if (input.action === "nudge_interest") return { success: true, ...(await nudgeBikeInterest(orgId)) };
  if (input.action === "booking_link") {
    await sendBikeBookingLink(orgId, input.memberId);
    return { success: true, sent: 1 };
  }
  if (input.action === "checkout") {
    // Org-wide (scope null): v1 has no event context. The writer still refuses an archived event.
    await checkoutBikeRental(orgId, {
      actorId,
      rentalId: input.rentalId,
      bikeInventoryId: input.bikeInventoryId,
      scope: null,
    });
    return { success: true };
  }
  await dbAdmin.transaction(async (tx) => {
    const now = new Date().toISOString();
    if (input.action === "add") {
      const type = await tx.query.bikeTypes.findFirst({
        where: and(eq(bikeTypes.orgId, orgId), eq(bikeTypes.id, input.typeId)),
      });
      if (!type) throw new AdminBikeError("not_found", "Bike type not found");
      await tx.insert(bikeInventory).values({
        orgId,
        bikeId: input.bikeId.trim(),
        typeId: input.typeId,
        ownershipType: "camp_owned",
        notes: input.notes?.trim() || null,
      });
      return;
    }
    if (input.action === "bike_status") {
      const [bike] = await tx
        .select()
        .from(bikeInventory)
        .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, input.bikeId)))
        .for("update");
      if (!bike) throw new AdminBikeError("not_found", "Bike not found");
      assertValidBikeStatus(bike.status);
      assertValidBikeStatusTransition(bike.status, input.status);
      await tx
        .update(bikeInventory)
        .set({ status: input.status, notes: input.notes || null, updatedAt: now })
        .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bike.id)));
      return;
    }
    // Rental writes follow the lattice: org, rental, event (context/knowledge/patterns/event-row-lock-order.md).
    await lockOrgKeyShare(tx, orgId);
    const [rental] = await tx
      .select()
      .from(bikeRentals)
      .where(and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.id, input.rentalId)))
      .for("update");
    if (!rental) throw new AdminBikeError("not_found", "Rental not found");
    assertValidRentalStatus(rental.status);
    // Reconciliation: a deposit paid after the event is recorded on an archived event too (playa-0i3qp.11.2.40 decisions).
    if (input.action === "mark_paid") {
      if (rental.status !== "pending_payment") throw new AdminBikeError("not_found", "Pending bike rental not found");
      await tx
        .update(bikeRentals)
        .set({
          status: "reserved",
          depositPaid: true,
          paymentTransactionId: `manual:${input.confirmationNumber.trim()}`,
          updatedAt: now,
        })
        .where(and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.id, rental.id)));
      return;
    }
    if (input.action === "rental_status") {
      // Refused on an archived event, the move to cancelled included; return is the reconciliation path.
      // A rental with a bike fires bike_rentals_event_window_guard, which locks the event FOR UPDATE:
      // take that mode now so two status changes on one event cannot deadlock upgrading FOR SHARE.
      await assertEventWritable(tx, orgId, rental.eventId, { lock: rental.bikeId ? "update" : "share" });
      assertValidRentalStatusTransition(rental.status, input.status);
      await tx
        .update(bikeRentals)
        .set({ status: input.status, updatedAt: now })
        .where(and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.id, rental.id)));
      return;
    }
    // Reconciliation: a return settles the deposit after the event, so it is allowed on an archived event (playa-0i3qp.11.2.32 decisions).
    const bikeId = rental.bikeId;
    if (!bikeId) throw new AdminBikeError("not_found", "Rental or bike not found");
    const [bike] = await tx
      .select()
      .from(bikeInventory)
      .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bikeId)))
      .for("update");
    if (!bike) throw new AdminBikeError("not_found", "Bike not found");
    assertValidBikeStatus(bike.status);
    assertReturnPreconditions({ status: rental.status, bike_id: rental.bikeId });
    await tx
      .update(bikeInventory)
      .set({ status: "available", currentRenterId: null, notes: input.damageNotes || null, updatedAt: now })
      .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bikeId)));
    await tx
      .update(bikeRentals)
      .set({
        status: "returned",
        returnedAt: now,
        returnedTo: actorId,
        depositStatus: input.depositStatus,
        damageNotes: input.damageNotes || null,
        updatedAt: now,
      })
      .where(and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.id, rental.id)));
  });
  return { success: true };
}
