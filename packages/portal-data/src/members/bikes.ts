import { type DbSchema, dbAdmin } from "@playa-os/db/client";
import { legacyCampYearDetails } from "@playa-os/db/schema";
import { bikeInventory, bikeRentals, bikeTypes } from "@playa-os/db/schema/bikes";
import { campYears } from "@playa-os/db/schema/camp-years";
import { documentSignatures, documents } from "@playa-os/db/schema/documents";
import { profiles } from "@playa-os/db/schema/profiles";
import { and, eq, isNotNull, notInArray } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { loadBikeWaiverStatus } from "../bikes/waiver-scope";
import { reserveEventBike } from "../bikes/writers";
import { lockOrgShare } from "../participation/org-lock";
import { bikeRentalScopeCondition } from "./bike-rental-scope";

interface Actor {
  orgId: string;
  profileId: string;
  year?: number;
  /**
   * The event the caller resolved (ADR-132), with `year` as its label. Unset is the annual path:
   * `year`, or the configured active camp year.
   */
  eventId?: string;
}

/** The event scope an actor names, or null on the annual path. Requires `year` with `eventId`. */
function eventScopeOf(input: Actor): { kind: "event"; event: { id: string }; year: number } | null {
  if (!input.eventId) return null;
  if (input.year === undefined) throw new MemberBikeError("validation", "An event scope needs its year");
  return { kind: "event", event: { id: input.eventId }, year: input.year };
}
export class MemberBikeError extends Error {
  constructor(
    public code: "not_found" | "conflict" | "validation",
    message: string,
  ) {
    super(message);
  }
}
async function resolveYear(db: PostgresJsDatabase<DbSchema>, input: Actor) {
  const row = await db.query.campYears.findFirst({
    columns: { year: true },
    where: and(
      eq(campYears.orgId, input.orgId),
      input.year === undefined ? eq(campYears.status, "active") : eq(campYears.year, input.year),
    ),
  });
  if (!row) throw new MemberBikeError("validation", "Camp year not found");
  return row.year;
}
export const YEAR_MOVED_TO_EVENT = "This camp year has moved to an event. Reserve your bike for the event instead.";

/**
 * Refuse an annual (event-less) bike reservation for a year that has become an event. Rentals with
 * no event of the event's legacy source year show inside that event (`bikeRentalScopeCondition`),
 * so an annual write there would add a row to the event without its archived-event check
 * (playa-0i3qp.11.39). Years with no legacy-source event keep working.
 */
export async function assertAnnualBikeYearOpen(
  db: Pick<PostgresJsDatabase<DbSchema>, "select">,
  orgId: string,
  year: number,
): Promise<void> {
  const [migrated] = await db
    .select({ eventId: legacyCampYearDetails.eventId })
    .from(legacyCampYearDetails)
    .where(and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.sourceYear, year)))
    .limit(1);
  if (migrated) throw new MemberBikeError("validation", YEAR_MOVED_TO_EVENT);
}
async function waiverStatus(db: PostgresJsDatabase<DbSchema>, input: Actor, year: number) {
  const document = await db.query.documents.findFirst({
    columns: { id: true },
    where: and(
      eq(documents.orgId, input.orgId),
      eq(documents.year, year),
      eq(documents.documentType, "bike_waiver"),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
    ),
    orderBy: [documents.id],
  });
  const signature = document
    ? await db.query.documentSignatures.findFirst({
        columns: { id: true },
        where: and(
          eq(documentSignatures.orgId, input.orgId),
          eq(documentSignatures.documentId, document.id),
          eq(documentSignatures.userId, input.profileId),
        ),
      })
    : null;
  return { signed: !!signature, documentId: document?.id ?? null };
}
export async function getMemberFleetStatus(input: Actor) {
  const event = eventScopeOf(input);
  const year = event ? event.year : await resolveYear(dbAdmin, input);
  const [types, inventory, rentals, waiver] = await Promise.all([
    dbAdmin.query.bikeTypes.findMany({
      columns: { id: true, name: true, description: true },
      where: and(eq(bikeTypes.orgId, input.orgId), eq(bikeTypes.isActive, true)),
      orderBy: [bikeTypes.name, bikeTypes.id],
    }),
    dbAdmin.query.bikeInventory.findMany({
      columns: { typeId: true },
      where: and(
        eq(bikeInventory.orgId, input.orgId),
        eq(bikeInventory.status, "available"),
        eq(bikeInventory.ownershipType, "camp_owned"),
      ),
    }),
    dbAdmin
      .select({
        id: bikeRentals.id,
        status: bikeRentals.status,
        bikeType: bikeTypes.name,
        bikeNumber: bikeInventory.bikeId,
      })
      .from(bikeRentals)
      .leftJoin(bikeTypes, and(eq(bikeTypes.id, bikeRentals.typeId), eq(bikeTypes.orgId, input.orgId)))
      .leftJoin(bikeInventory, and(eq(bikeInventory.id, bikeRentals.bikeId), eq(bikeInventory.orgId, input.orgId)))
      .where(
        and(
          eq(bikeRentals.orgId, input.orgId),
          eq(bikeRentals.memberId, input.profileId),
          bikeRentalScopeCondition(input.orgId, event ?? { kind: "annual", year }),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      )
      .orderBy(bikeRentals.createdAt, bikeRentals.id)
      .limit(1),
    event ? loadBikeWaiverStatus(input.orgId, input.profileId, event) : waiverStatus(dbAdmin, input, year),
  ]);
  const counts = new Map<string, number>();
  for (const row of inventory) counts.set(row.typeId, (counts.get(row.typeId) ?? 0) + 1);
  return {
    bikeTypes: types.map((type) => ({ ...type, available: counts.get(type.id) ?? 0 })),
    rental: rentals[0] ?? null,
    hasSignedWaiver: waiver.signed,
    year,
    eventId: event?.event.id ?? null,
  };
}
export async function reserveMemberFleetBike(input: Actor & { bikeTypeId: string }) {
  const event = eventScopeOf(input);
  if (event) return reserveMemberEventFleetBike(input, event);
  return dbAdmin.transaction(async (tx) => {
    // The org first, FOR SHARE: the canonical-event backfill holds it FOR NO KEY UPDATE while it
    // moves a year to an event, so the legacy-year read below waits for that backfill and sees its rows.
    await lockOrgShare(tx, input.orgId);
    const year = await resolveYear(tx, input);
    const [member] = await tx
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)))
      .for("update");
    if (!member) throw new MemberBikeError("not_found", "Member not found");
    await assertAnnualBikeYearOpen(tx, input.orgId, year);
    const type = await tx.query.bikeTypes.findFirst({
      where: and(eq(bikeTypes.id, input.bikeTypeId), eq(bikeTypes.orgId, input.orgId), eq(bikeTypes.isActive, true)),
    });
    if (!type) throw new MemberBikeError("not_found", "Bike type not found");
    const existing = await tx.query.bikeRentals.findFirst({
      columns: { id: true },
      where: and(
        eq(bikeRentals.memberId, input.profileId),
        eq(bikeRentals.orgId, input.orgId),
        eq(bikeRentals.year, year),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
      ),
    });
    if (existing) throw new MemberBikeError("conflict", "You already have an active bike reservation");
    const waiver = await waiverStatus(tx, input, year);
    const [row] = await tx
      .insert(bikeRentals)
      .values({
        memberId: input.profileId,
        orgId: input.orgId,
        typeId: input.bikeTypeId,
        year,
        status: waiver.signed ? "pending_payment" : "pending_waiver",
        depositAmount: type.depositAmount,
        waiverSignedAt: waiver.signed ? new Date().toISOString() : null,
        waiverDocumentId: waiver.signed ? waiver.documentId : null,
      })
      .returning({ id: bikeRentals.id, status: bikeRentals.status });
    if (!row) throw new Error("Failed to reserve bike");
    return {
      ...row,
      depositAmount: type.depositAmount === null ? null : Number(type.depositAmount),
      waiverSigned: waiver.signed,
    };
  });
}

/**
 * The event path of {@link reserveMemberFleetBike}: the writer the portal uses (ADR-132), so the
 * member must take part in the event and an archived event is refused inside the transaction.
 */
async function reserveMemberEventFleetBike(
  input: Actor & { bikeTypeId: string },
  event: { kind: "event"; event: { id: string }; year: number },
) {
  const type = await dbAdmin.query.bikeTypes.findFirst({
    columns: { id: true },
    where: and(eq(bikeTypes.id, input.bikeTypeId), eq(bikeTypes.orgId, input.orgId), eq(bikeTypes.isActive, true)),
  });
  if (!type) throw new MemberBikeError("not_found", "Bike type not found");
  const waiver = await loadBikeWaiverStatus(input.orgId, input.profileId, event);
  const row = await reserveEventBike(input.orgId, event, input.profileId, input.bikeTypeId, waiver);
  return {
    ...row,
    depositAmount: row.depositAmount === null ? null : Number(row.depositAmount),
    waiverSigned: waiver.signed,
  };
}
