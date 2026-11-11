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
): Promise<{ id: string; status: string; depositAmount: string | null }> {
  // Postgres returns ids lowercase; a caller's uppercase id would miss the lock result.
  const memberId = profileId.toLowerCase();
  const typeId = bikeTypeId.toLowerCase();
  const eventId = scope.kind === "event" ? scope.event.id.toLowerCase() : null;
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    const locked = await lockShelterProfiles(tx, orgId, [memberId]);
    if (!locked.has(memberId)) throw new NotFoundError("Member", profileId);

    const [type] = await tx
      .select({ depositAmount: bikeTypes.depositAmount })
      .from(bikeTypes)
      // A retired (inactive) type is not reservable on any path that shares this writer.
      .where(and(eq(bikeTypes.id, typeId), eq(bikeTypes.orgId, orgId), eq(bikeTypes.isActive, true)))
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

    const [row] = await tx
      .insert(bikeRentals)
      .values({
        memberId,
        typeId,
        eventId,
        year: scope.year,
        status: waiver.signed ? "pending_payment" : "pending_waiver",
        depositAmount: type.depositAmount,
        waiverSignedAt: waiver.signed ? new Date().toISOString() : null,
        waiverDocumentId: waiver.signed ? waiver.documentId : null,
        orgId,
      })
      .returning({ id: bikeRentals.id, status: bikeRentals.status, depositAmount: bikeRentals.depositAmount });
    if (!row) throw new Error("Failed to reserve bike");
    return row;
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
 * deposit is missing, or (reason `EVENT_WINDOW_REQUIRED`) when the event has no dates or timezone.
 * Throws `EventReadOnlyError` when the rental's event is archived.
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
      .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)))
      .catch(rethrowWindowTriggerError);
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

/** Reasons an event assign gives an API caller, beside the HTTP status. */
export const BIKE_NOT_AVAILABLE = "BIKE_NOT_AVAILABLE";
export const ACTIVE_RENTAL_EXISTS = "ACTIVE_RENTAL_EXISTS";
export const EVENT_WINDOW_REQUIRED = "EVENT_WINDOW_REQUIRED";

const MAX_CAUSE_DEPTH = 5;

/** The window trigger's refusals, by SQLSTATE and constraint, as the error an admin can act on. */
const WINDOW_TRIGGER_ERRORS: Record<string, () => AdminBikeError> = {
  "23514:bike_rentals_event_window_required": () =>
    new AdminBikeError(
      "validation",
      "Set the event's dates and timezone before assigning bikes to it.",
      EVENT_WINDOW_REQUIRED,
    ),
  "23P01:bike_rentals_event_window_exclusion": () =>
    new AdminBikeError(
      "conflict",
      "This bike is already allocated to another event at overlapping dates.",
      BIKE_NOT_AVAILABLE,
    ),
};

/**
 * Turn the rental window trigger's refusals into errors an admin can act on: an event with no dates
 * or timezone (23514 on `bike_rentals_event_window_required`), and a bike already held by a rental
 * in an overlapping event (23P01 on `bike_rentals_event_window_exclusion`). Attach it to the rental
 * write that fires the trigger, inside the transaction, so the write still rolls back. Drizzle wraps
 * the driver error in `cause`, so a bounded chain is inspected. Any other error is rethrown as is.
 */
function rethrowWindowTriggerError(err: unknown): never {
  let current: unknown = err;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current && typeof current === "object"; depth++) {
    const record = current as { code?: unknown; constraint_name?: unknown; constraint?: unknown; cause?: unknown };
    const mapped =
      WINDOW_TRIGGER_ERRORS[`${String(record.code)}:${String(record.constraint_name ?? record.constraint)}`];
    if (mapped) throw mapped();
    current = record.cause;
  }
  throw err;
}

export interface EventBikeAssign {
  /** The admin assigning the bike; recorded as `checked_out_by`. */
  actorId: string;
  memberId: string;
  bikeInventoryId: string;
  /** The event, with the year a new rental records. */
  scope: Extract<BikeReserveScope, { kind: "event" }>;
}

/**
 * Assign a bike to a member in an event (`/api/v1` `POST /bikes/{id}/assign`, ADR-132). Mirrors the
 * annual `assignBike`: the member's reserved rental of the bike's type in the event is advanced to
 * `checked_out`; with none, a `checked_out` rental is created on the event. Like the annual assign,
 * it checks neither the waiver nor the deposit: an admin assign is the override. A new rental still
 * needs the member to take part in the event, because `bike_rentals` keys its member to
 * `event_participations`.
 *
 * Lock order matches {@link checkoutBikeRental}: org, the admin's and the member's profiles in id
 * order, the reserved rental, the event FOR UPDATE, the member's participation (new rental only), the
 * bike, the writes. The rental's window trigger locks the event FOR UPDATE and then the bike, so the
 * event comes before the bike here too; the reverse would deadlock with a checkout on the same event.
 * The rental lock keeps its event and status fixed, so its scope still holds after the event lock.
 *
 * Throws `AdminBikeError`: `not_found` for a missing bike, member or admin; `conflict` with reason
 * `BIKE_NOT_AVAILABLE` when the bike is not available or a rental in an overlapping event holds it, or `ACTIVE_RENTAL_EXISTS` when the member has
 * another active rental in the event, or plain `conflict` when the bike's type changed under the lock;
 * `validation` with reason `EVENT_WINDOW_REQUIRED` when the event has no dates or timezone. Throws
 * `ValidationError(NOT_TAKING_PART)` and
 * `EventReadOnlyError` from the event checks.
 */
export async function assignEventBike(orgId: string, input: EventBikeAssign): Promise<{ rentalId: string }> {
  const actorId = input.actorId.toLowerCase();
  const memberId = input.memberId.toLowerCase();
  const bikeId = input.bikeInventoryId.toLowerCase();
  const eventId = input.scope.event.id.toLowerCase();
  const inScope = bikeRentalScopeCondition(orgId, input.scope);
  return dbAdmin.transaction(async (tx) => {
    await lockOrgKeyShare(tx, orgId);
    // The type is read without a lock: a bike's type is never changed by the writers that lock it.
    const [type] = await tx
      .select({ typeId: bikeInventory.typeId })
      .from(bikeInventory)
      .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)))
      .limit(1);
    if (!type) throw new AdminBikeError("not_found", "Bike not found");
    const locked = await lockShelterProfiles(tx, orgId, [...new Set([actorId, memberId])].sort());
    if (!locked.has(actorId)) throw new AdminBikeError("not_found", "Admin profile not found");
    if (!locked.has(memberId)) throw new AdminBikeError("not_found", "Member not found");

    const memberInScope = and(eq(bikeRentals.orgId, orgId), eq(bikeRentals.memberId, memberId), inScope);
    const [reserved] = await tx
      .select({ id: bikeRentals.id })
      .from(bikeRentals)
      .where(and(memberInScope, eq(bikeRentals.typeId, type.typeId), eq(bikeRentals.status, "reserved")))
      .limit(1)
      .for("no key update");

    // Lattice exception (ADR-132, event-row-lock-order.md): the rental and the bike are rows only bike
    // writers lock, but the bike still comes after the event. The window trigger this write fires locks
    // the event FOR UPDATE and then the bike, as checkoutBikeRental does; locking the bike first would
    // deadlock with a checkout on the same event.
    await assertEventWritable(tx, orgId, eventId, { lock: "update" });
    if (!reserved) {
      const [active] = await tx
        .select({ id: bikeRentals.id })
        .from(bikeRentals)
        .where(and(memberInScope, notInArray(bikeRentals.status, ["returned", "cancelled"])))
        .limit(1);
      if (active) {
        throw new AdminBikeError("conflict", "Member already has an active bike rental", ACTIVE_RENTAL_EXISTS);
      }
      await lockActiveParticipation(tx, orgId, eventId, memberId, NOT_TAKING_PART);
    }

    const [bike] = await tx
      .select({ status: bikeInventory.status, typeId: bikeInventory.typeId })
      .from(bikeInventory)
      .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)))
      .limit(1)
      .for("no key update");
    if (!bike) throw new AdminBikeError("not_found", "Bike not found");
    // The type was read before the locks; an edit in between would match a rental of the old type.
    if (bike.typeId !== type.typeId)
      throw new AdminBikeError("conflict", "The bike changed while assigning. Try again.");
    if (bike.status !== "available") {
      throw new AdminBikeError("conflict", "Bike is not available for assignment", BIKE_NOT_AVAILABLE);
    }

    const now = new Date().toISOString();
    await tx
      .update(bikeInventory)
      .set({ status: "rented", currentRenterId: memberId, updatedAt: now })
      .where(and(eq(bikeInventory.id, bikeId), eq(bikeInventory.orgId, orgId)));
    const checkedOut = { bikeId, status: "checked_out", checkedOutAt: now, checkedOutBy: actorId, updatedAt: now };
    if (reserved) {
      await tx
        .update(bikeRentals)
        .set(checkedOut)
        .where(and(eq(bikeRentals.id, reserved.id), eq(bikeRentals.orgId, orgId)))
        .catch(rethrowWindowTriggerError);
      return { rentalId: reserved.id };
    }
    const [created] = await tx
      .insert(bikeRentals)
      .values({ ...checkedOut, memberId, typeId: type.typeId, eventId, year: input.scope.year, orgId })
      .returning({ id: bikeRentals.id })
      .catch(rethrowWindowTriggerError);
    if (!created) throw new Error("Failed to create rental");
    return { rentalId: created.id };
  });
}
