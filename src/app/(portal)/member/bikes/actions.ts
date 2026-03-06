"use server";

import { and, eq, notInArray } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { bikeRentals, bikeTypes, documentSignatures, documents } from "@/lib/drizzle/schema/schema";
import { requireOrgContext } from "@/lib/auth/clerk";
import { logError } from "@/lib/errors/logger";

export async function reserveBike(userId: string, bikeTypeId: string) {
  const { orgId } = await requireOrgContext();

  // Get bike type details for deposit amount
  const bikeType = await db.query.bikeTypes.findFirst({
    where: and(eq(bikeTypes.id, bikeTypeId), eq(bikeTypes.orgId, orgId)),
    columns: { depositAmount: true },
  });

  if (!bikeType) {
    logError("Bike type not found", { action: "reserveBike" });
    return { error: "Bike type not found" };
  }

  // Check if user already has an active rental
  const existingRental = await db.query.bikeRentals.findFirst({
    where: and(
      eq(bikeRentals.memberId, userId),
      eq(bikeRentals.year, new Date().getFullYear()),
      notInArray(bikeRentals.status, ["returned", "cancelled"]),
      eq(bikeRentals.orgId, orgId),
    ),
    columns: { id: true },
  });

  if (existingRental) {
    logError("User already has an active rental", { action: "reserveBike" });
    return { error: "You already have an active bike reservation" };
  }

  // Check if user has signed the bike waiver
  const waiverDoc = await db.query.documents.findFirst({
    where: and(
      eq(documents.documentType, "bike_waiver"),
      eq(documents.isActive, true),
      eq(documents.orgId, orgId),
    ),
    columns: { id: true },
  });

  let waiverSigned = false;
  let waiverDocId: string | null = null;

  if (waiverDoc) {
    const signature = await db.query.documentSignatures.findFirst({
      where: and(
        eq(documentSignatures.documentId, waiverDoc.id),
        eq(documentSignatures.userId, userId),
        eq(documentSignatures.orgId, orgId),
      ),
      columns: { id: true },
    });

    waiverSigned = !!signature;
    waiverDocId = waiverDoc.id;
  }

  // Create the rental record
  try {
    await db.insert(bikeRentals).values({
      memberId: userId,
      typeId: bikeTypeId,
      year: new Date().getFullYear(),
      status: waiverSigned ? "pending_payment" : "pending_waiver",
      depositAmount: bikeType.depositAmount,
      waiverSignedAt: waiverSigned ? new Date().toISOString() : null,
      waiverDocumentId: waiverSigned ? waiverDocId : null,
      orgId,
    });
  } catch (err) {
    logError(err, { action: "reserveBike" });
    return { error: String(err) };
  }

  invalidate.memberBikes();
  track(userId, EVENTS.BIKE_RESERVED, { bikeTypeId });
  return { success: true };
}

export async function cancelBikeRental(rentalId: string) {
  const { orgId } = await requireOrgContext();

  try {
    await db
      .update(bikeRentals)
      .set({ status: "cancelled" })
      .where(and(eq(bikeRentals.id, rentalId), eq(bikeRentals.orgId, orgId)));
  } catch (err) {
    logError(err, { action: "cancelBikeRental" });
    return { error: String(err) };
  }

  invalidate.memberBikes();
  return { success: true };
}
