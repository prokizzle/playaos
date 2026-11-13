/**
 * Member cancel of an in-house fleet bike rental (playa-0i3qp.11.2.33, ADR-132: archived events are
 * read-only). This is the only cancel writer: the portal REST route and services/api v1 both
 * call it, so the archived-event check cannot be skipped.
 */

import { BikeNotFoundError } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { bikeRentals } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { and, eq, inArray } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";

/** Statuses from which a member may cancel. */
const CANCELLABLE_RENTAL_STATUSES = ["pending_waiver", "pending_payment", "reserved"] as const;

/**
 * Cancel a member's rental. Owner + org scoped.
 *
 * The rental row is locked FOR UPDATE, then its event is held FOR SHARE until commit, so an archive
 * of the event waits for the cancel (and a cancel waits for an archive in flight). The UPDATE still
 * requires a cancellable status, so a concurrent checkout is never overwritten.
 *
 * Throws {@link BikeNotFoundError} when the rental is missing, not owned, or not cancellable (404 at
 * the HTTP edge), and `EventReadOnlyError` when the rental's event is archived.
 */
export async function cancelMemberBikeRental(input: {
  orgId: string;
  memberId: string;
  rentalId: string;
  /** The caller may not see draft events: a draft-event rental is the same 404 as an unknown one. */
  hideDrafts: boolean;
}): Promise<{ id: string }> {
  const owned = and(
    eq(bikeRentals.id, input.rentalId),
    eq(bikeRentals.memberId, input.memberId),
    eq(bikeRentals.orgId, input.orgId),
  );
  return dbAdmin.transaction(async (tx) => {
    const [rental] = await tx
      .select({ id: bikeRentals.id, eventId: bikeRentals.eventId })
      .from(bikeRentals)
      .where(owned)
      .for("update")
      .limit(1);
    if (!rental) throw new BikeNotFoundError("Rental not found or cannot be cancelled");
    try {
      await assertEventWritable(tx, input.orgId, rental.eventId, { hideDrafts: input.hideDrafts });
    } catch (error) {
      // A hidden draft event reads as an unknown rental, the same body (ADR-128, playa-0i3qp.11.138).
      if (error instanceof NotFoundError) throw new BikeNotFoundError("Rental not found or cannot be cancelled");
      throw error;
    }

    const [updated] = await tx
      .update(bikeRentals)
      .set({ status: "cancelled", updatedAt: new Date().toISOString() })
      .where(and(owned, inArray(bikeRentals.status, [...CANCELLABLE_RENTAL_STATUSES])))
      .returning({ id: bikeRentals.id });
    if (!updated) throw new BikeNotFoundError("Rental not found or cannot be cancelled");
    return updated;
  });
}
