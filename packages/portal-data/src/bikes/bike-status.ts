/**
 * Admin bike inventory status changes (playa-0i3qp.11.40). The one writer both the portal action and
 * the v1 `bike_status` operation call, so the transition rule cannot drift between them.
 *
 * Bike inventory is org-level stock with no event, so there is no archived-event check. Callers have
 * already admitted an admin; this runs on dbAdmin and bypasses RLS.
 */

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";

import { assertValidBikeStatus, assertValidBikeStatusTransition, type BikeStatus } from "../contracts/inventory";
import { AdminBikeError } from "../members/admin-bike-error";

export interface BikeStatusChange {
  bikeId: string;
  status: BikeStatus;
  notes?: string | null;
}

/** The statuses a bike may move to while a rental has it checked out; the return settles both. */
const CHECKED_OUT_TARGETS: ReadonlySet<BikeStatus> = new Set<BikeStatus>(["rented", "maintenance"]);

/**
 * Moves one bike to `status` along `BIKE_STATUS_TRANSITIONS`, under the bike's row lock.
 *
 * - Unknown bike (or another org's): `AdminBikeError("not_found")`.
 * - A move the table does not allow: `ContractError` precondition.
 * - Any move other than to rented or maintenance while a rental still has the bike checked out:
 *   `AdminBikeError("conflict")`, reason `BIKE_CHECKED_OUT`. Available would free the bike without
 *   the return; retired is terminal, and `settleBikeReturn` refuses it, so the rental and its deposit
 *   could never settle (#2392 review). Recording the return is the only way out. Checkout writes the
 *   bike row as well, so the lock held here orders this read after any checkout that committed first.
 */
export async function setBikeInventoryStatus(orgId: string, change: BikeStatusChange): Promise<void> {
  await dbAdmin.transaction(async (tx) => {
    const [bike] = await tx
      .select({ id: bikeInventory.id, status: bikeInventory.status })
      .from(bikeInventory)
      .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, change.bikeId)))
      .for("update");
    if (!bike) throw new AdminBikeError("not_found", "Bike not found");
    assertValidBikeStatus(bike.status);
    assertValidBikeStatusTransition(bike.status, change.status);

    if (change.status !== bike.status && !CHECKED_OUT_TARGETS.has(change.status)) {
      const [checkedOut] = await tx
        .select({ id: bikeRentals.id })
        .from(bikeRentals)
        .where(
          and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.bikeId, bike.id), eq(bikeRentals.status, "checked_out")),
        )
        .limit(1);
      if (checkedOut) {
        throw new AdminBikeError(
          "conflict",
          `This bike is still checked out. Record the return before making it ${change.status}.`,
          "BIKE_CHECKED_OUT",
        );
      }
    }

    await tx
      .update(bikeInventory)
      .set({ status: change.status, notes: change.notes || null, updatedAt: new Date().toISOString() })
      .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bike.id)));
  });
}

/**
 * The bike half of recording a return (#2392 review), called by the portal `returnBike` action and
 * the v1 `return` operation inside their transaction, after they lock the rental (checkout's order).
 *
 * A rented bike becomes available. A bike moved to maintenance while checked out stays in
 * maintenance: the return settles the rental and its deposit, and the repair still decides when the
 * bike goes back into stock. Any other status refuses the return: `AdminBikeError("conflict")`,
 * reason `BIKE_NOT_RENTED`. Either way the bike has no renter afterwards.
 */
export async function settleBikeReturn(
  tx: Tx,
  orgId: string,
  bikeId: string,
  damageNotes?: string | null,
): Promise<"available" | "maintenance"> {
  const [bike] = await tx
    .select({ id: bikeInventory.id, status: bikeInventory.status, notes: bikeInventory.notes })
    .from(bikeInventory)
    .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bikeId)))
    .for("update");
  if (!bike) throw new AdminBikeError("not_found", "Bike not found");
  assertValidBikeStatus(bike.status);
  if (bike.status !== "rented" && bike.status !== "maintenance") {
    throw new AdminBikeError(
      "conflict",
      `This bike is ${bike.status}, so the return cannot be recorded.`,
      "BIKE_NOT_RENTED",
    );
  }
  const status = bike.status === "rented" ? "available" : "maintenance";
  await tx
    .update(bikeInventory)
    .set({
      status,
      currentRenterId: null,
      // A maintenance bike keeps its repair note unless the return records damage.
      notes: status === "available" ? damageNotes || null : damageNotes || bike.notes,
      updatedAt: new Date().toISOString(),
    })
    .where(and(eq(bikeInventory.orgId, orgId), eq(bikeInventory.id, bike.id)));
  return status;
}
