/**
 * Bike rental writers (playa-0i3qp.11.2.40, playa-0i3qp.11.2.49; ADR-132: archived events are
 * read-only). Each write runs in one transaction and checks the rental's event there, holding it FOR
 * SHARE until commit, so an archive that commits after the caller's rendered-scope check still
 * refuses the write. Locks follow context/knowledge/patterns/event-row-lock-order.md.
 *
 * Callers have already admitted the caller and re-authorized the rendered scope: these functions run
 * on dbAdmin and bypass RLS.
 */

import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes } from "@playa-os/db/schema";
import { ConflictError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, notInArray, type SQL } from "drizzle-orm";

import { AdminBikeError } from "../members/admin-bike-error";
import { type BikeRentalScope, bikeRentalScopeCondition } from "../members/bike-rental-scope";
import { assertEventWritable } from "../org/event-writable";
import { lockActiveParticipation } from "../participation/active-participation-lock";
import { lockOrgKeyShare } from "../participation/org-lock";
import { lockShelterProfiles } from "../shelters/profile-lock";

/** The scope a member reserves in: the rendered scope, with the year its rental records. */
export type BikeReserveScope = BikeRentalScope & { year: number };

/** The member's bike waiver for the scope, read by the caller. */
export interface BikeReserveWaiver {
  documentId: string | null;
  signed: boolean;
}

/** The message a member sees when the event's participant list does not include them. */
export const NOT_TAKING_PART = "You are not taking part in this event";

/**
 * Reserve a bike type for a member in the rendered scope. Lock order: org, the member's profile, the
 * event, the member's participation, the insert. The profile lock also serializes two reserves by
 * the same member, so the active-rental check cannot pass twice.
 *
 * On an event, the member must take part in it (`lockActiveParticipation`): `bike_rentals` keys its
 * member to `event_participations`.
 */
export async function reserveEventBike(
  orgId: string,
  scope: BikeReserveScope,
  profileId: string,
  bikeTypeId: string,
  waiver: BikeReserveWaiver,
): Promise<void> {
  // Postgres returns ids lowercase; a caller's uppercase id would miss the lock result.
  const memberId = profileId.toLowerCase();
  const typeId = bikeTypeId.toLowerCase();
  const eventId = scope.kind === "event" ? scope.event.id.toLowerCase() : null;
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const locked = await lockShelterProfiles(tx, orgId, [memberId]);
    if (!locked.has(memberId)) throw new NotFoundError("Member", profileId);

    const [type] = await tx
      .select({ depositAmount: bikeTypes.depositAmount })
      .from(bikeTypes)
      .where(and(eq(bikeTypes.id, typeId), eq(bikeTypes.orgId, orgId)))
      .limit(1);
    if (!type) throw new NotFoundError("Bike type", bikeTypeId);

    const [existing] = await tx
      .select({ id: bikeRentals.id })
      .from(bikeRentals)
      .where(
        and(
          eq(bikeRentals.memberId, memberId),
          eq(bikeRentals.orgId, orgId),
          bikeRentalScopeCondition(orgId, scope),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      )
      .limit(1);
    if (existing) throw new ConflictError("You already have an active bike reservation");

    await assertEventWritable(tx, orgId, eventId);
    if (eventId) await lockActiveParticipation(tx, orgId, eventId, memberId, NOT_TAKING_PART);

    await tx.insert(bikeRentals).values({
      memberId,
      typeId,
      eventId,
      year: scope.year,
      status: waiver.signed ? "pending_payment" : "pending_waiver",
      depositAmount: type.depositAmount,
      waiverSignedAt: waiver.signed ? new Date().toISOString() : null,
      waiverDocumentId: waiver.signed ? waiver.documentId : null,
      orgId,
    });
  });
}

export interface BikeCheckout {
  /** The admin checking the bike out; recorded as `checked_out_by`. */
  actorId: string;
  rentalId: string;
  bikeInventoryId: string;
  /**
   * The rentals the caller may check out. The portal passes its rendered scope; null is org-wide, for
   * services/api v1, which has no event context.
   */
  scope: BikeRentalScope | null;
}

/**
 * Check a reserved rental out to an available bike. The one checkout writer: the portal action and
 * services/api v1 both call it.
 *
 * Lock order (event-row-lock-order.md): org, then the admin's and the renter's profiles in id order,
 * then the rental, its event (FOR UPDATE, the mode the rental's window trigger takes), the bike, the
 * updates. Checkouts on one event therefore run one at a time. `checked_out_by` and the bike's
 * `current_renter_id` take those profiles FOR KEY SHARE through their foreign keys. A registration
 * holds its member's profile FOR UPDATE and then waits for the event, so this writer locks the
 * renter's profile before the event, not at the bike update. The renter is read once without a lock
 * to know which profile to take, then checked again under the rental lock. Bike inventory is
 * org-level stock with no event, so it comes last.
 *
 * The rental's own rules are checked before the bike is locked. A return locks the rental and then
 * the bike, so a stale checkout of a rental that is already out must give up before it waits on that
 * bike.
 *
 * A legacy rental has no event of its own. Through the portal's event scope it belongs to that
 * event, so that event is the one held. Annual and org-wide (v1) legacy rentals have no event to hold.
 *
 * Throws `AdminBikeError`: `not_found` for a missing rental or bike, `conflict` when the rental is
 * not reserved, changed renter, or the bike is not available, `validation` when the waiver or the
 * deposit is missing. Throws `EventReadOnlyError` when the rental's event is archived.
 */
export async function checkoutBikeRental(orgId: string, input: BikeCheckout): Promise<void> {
  const actorId = input.actorId.toLowerCase();
  const rentalId = input.rentalId.toLowerCase();
  const bikeId = input.bikeInventoryId.toLowerCase();
  const scopeEventId = input.scope?.kind === "event" ? input.scope.event.id.toLowerCase() : null;
  const inScope: SQL | undefined = input.scope ? bikeRentalScopeCondition(orgId, input.scope) : undefined;
  const rentalWhere = and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId), inScope);
  await dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const [renter] = await tx.select({ memberId: bikeRentals.memberId }).from(bikeRentals).where(rentalWhere).limit(1);
    if (!renter) throw new AdminBikeError("not_found", "Rental not found");
    const locked = await lockShelterProfiles(tx, orgId, [actorId, renter.memberId].sort());
    if (!locked.has(actorId)) throw new AdminBikeError("not_found", "Admin profile not found");

    const [rental] = await tx
      .select({
        memberId: bikeRentals.memberId,
        eventId: bikeRentals.eventId,
        status: bikeRentals.status,
        waiverSignedAt: bikeRentals.waiverSignedAt,
        depositPaid: bikeRentals.depositPaid,
      })
      .from(bikeRentals)
      .where(rentalWhere)
      .limit(1)
      .for("no key update");
    if (!rental) throw new AdminBikeError("not_found", "Rental not found");
    if (rental.memberId !== renter.memberId) {
      throw new AdminBikeError("conflict", "The rental changed while checking out. Try again.");
    }
    assertRentalCheckoutAllowed(rental);
    // The rental update below fires bike_rentals_event_window_guard, which locks the rental's event
    // FOR UPDATE and then the bike. Take that mode now, before the bike: holding FOR SHARE here would
    // deadlock two checkouts of the same event on the upgrade. A legacy rental has no event of its
    // own, so the trigger skips it and the scope's event is only held FOR SHARE.
    await assertEventWritable(tx, orgId, rental.eventId ?? scopeEventId, {
      lock: rental.eventId ? "update" : "share",
    });

    const [bike] = await tx
      .select({ status: bikeInventory.status })
      .from(bikeInventory)
      .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)))
      .limit(1)
      .for("no key update");
    if (!bike) throw new AdminBikeError("not_found", "Bike not found");
    if (bike.status !== "available") throw new AdminBikeError("conflict", "Bike is not available for checkout");

    const now = new Date().toISOString();
    await tx
      .update(bikeInventory)
      .set({ status: "rented", currentRenterId: rental.memberId, updatedAt: now })
      .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)));
    await tx
      .update(bikeRentals)
      .set({ bikeId, status: "checked_out", checkedOutAt: now, checkedOutBy: actorId, updatedAt: now })
      .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)));
  });
}

/** The rental's checkout rules, with messages an admin can act on. The rental is locked, so they hold to commit. */
function assertRentalCheckoutAllowed(rental: {
  status: string;
  waiverSignedAt: string | null;
  depositPaid: boolean | null;
}): void {
  if (rental.status !== "reserved") {
    throw new AdminBikeError("conflict", `Rental is ${rental.status}, cannot check out`);
  }
  if (!rental.waiverSignedAt) {
    throw new AdminBikeError(
      "validation",
      "The member hasn't signed the bike waiver yet. Ask them to sign it, then check the bike out.",
    );
  }
  if (!rental.depositPaid) {
    throw new AdminBikeError(
      "validation",
      "The deposit isn't marked paid yet. Mark the rental paid, then check the bike out.",
    );
  }
}
