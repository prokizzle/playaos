import type { Tx } from "@playa-os/db";
import { bikeInventory, bikeRentals, events } from "@playa-os/db/schema";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Lock what reopening a refunded payment's reserved rentals touches, before the update, in the
 * order every bike writer takes it (context/knowledge/patterns/event-row-lock-order.md): the rentals
 * by id, then their events FOR UPDATE by id, then their bikes FOR NO KEY UPDATE by id.
 *
 * Without it the `pending_payment` update fires the bike window trigger row by row in scan order,
 * taking each rental's event and then its bike mid-statement. Two of those events in the other
 * order from an import holding one of them, or a bike taken before an event another writer holds,
 * deadlocks (playa-0i3qp.11.128). With the locks held, the trigger only re-takes them.
 */
export async function lockRefundedRentalWindows(tx: Tx, orgId: string, transactionId: string): Promise<void> {
  const rentals = await tx
    .select({ id: bikeRentals.id, eventId: bikeRentals.eventId, bikeId: bikeRentals.bikeId })
    .from(bikeRentals)
    .where(
      and(
        eq(bikeRentals.orgId, orgId),
        eq(bikeRentals.paymentTransactionId, transactionId),
        eq(bikeRentals.status, "reserved"),
      ),
    )
    .orderBy(bikeRentals.id)
    .for("no key update");
  // The trigger checks a rental's window only when it has both an event and a bike.
  const windowed = rentals.filter((rental) => rental.eventId !== null && rental.bikeId !== null);
  const eventIds = [...new Set(windowed.map((rental) => rental.eventId as string))].sort();
  const bikeIds = [...new Set(windowed.map((rental) => rental.bikeId as string))].sort();
  if (eventIds.length > 0)
    await tx
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.orgId, orgId), inArray(events.id, eventIds)))
      .orderBy(events.id)
      .for("update");
  if (bikeIds.length > 0)
    await tx
      .select({ id: bikeInventory.id })
      .from(bikeInventory)
      .where(and(eq(bikeInventory.orgId, orgId), inArray(bikeInventory.id, bikeIds)))
      .orderBy(bikeInventory.id)
      .for("no key update");
}
