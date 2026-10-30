import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { bikeInventory, bikeRentals, bikeTypes, documentSignatures, documents } from "@playa-os/db/schema";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";

const reserveBikeSchema = z.object({
  bikeTypeId: z.string().uuid("Invalid bike type ID"),
});

/**
 * GET /api/member/bikes
 * Returns available bike types, user's current rental, and waiver status.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const orgId = user.orgId;
    const year = await getActiveCampYear(orgId);

    // Fetch bike types and waiver doc in parallel, rental with explicit join
    const [types, waiverDoc] = await Promise.all([
      dbAdmin.query.bikeTypes.findMany({
        where: and(eq(bikeTypes.isActive, true), eq(bikeTypes.orgId, orgId)),
      }),
      dbAdmin.query.documents.findFirst({
        where: and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
      }),
    ]);

    // Fetch rental with explicit join to avoid `with:` recursion issue
    const rentalRows = await dbAdmin
      .select({
        id: bikeRentals.id,
        status: bikeRentals.status,
        depositAmount: bikeRentals.depositAmount,
        depositPaid: bikeRentals.depositPaid,
        checkedOutAt: bikeRentals.checkedOutAt,
        bikeTypeName: bikeTypes.name,
        inventoryBikeId: bikeInventory.bikeId,
      })
      .from(bikeRentals)
      .leftJoin(bikeTypes, eq(bikeRentals.typeId, bikeTypes.id))
      .leftJoin(bikeInventory, eq(bikeRentals.bikeId, bikeInventory.id))
      .where(
        and(
          eq(bikeRentals.memberId, user.id),
          eq(bikeRentals.year, year),
          eq(bikeRentals.orgId, orgId),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      )
      .limit(1);

    const rentalRow = rentalRows[0] ?? null;

    // Check waiver status
    let hasSignedWaiver = false;
    if (waiverDoc) {
      const signature = await dbAdmin.query.documentSignatures.findFirst({
        columns: { id: true },
        where: and(eq(documentSignatures.documentId, waiverDoc.id), eq(documentSignatures.userId, user.id)),
      });
      hasSignedWaiver = !!signature;
    }

    const bikeTypeList = types.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      dailyRate: t.dailyRate,
      depositAmount: t.depositAmount,
    }));

    const currentRental = rentalRow
      ? {
          id: rentalRow.id,
          status: rentalRow.status,
          bikeTypeName: rentalRow.bikeTypeName ?? null,
          bikeId: rentalRow.inventoryBikeId ?? null,
          depositAmount: rentalRow.depositAmount,
          depositPaid: rentalRow.depositPaid,
          checkedOutAt: rentalRow.checkedOutAt,
        }
      : null;

    return apiSuccess({ bikeTypes: bikeTypeList, currentRental, hasSignedWaiver, year });
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to fetch bike data", 500);
  }
}

/**
 * POST /api/member/bikes
 * Reserves a bike. Validates waiver status and checks for existing active rental.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();
    const validated = reserveBikeSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { bikeTypeId } = validated.data;
    const orgId = user.orgId;
    const year = await getActiveCampYear(orgId);

    // Get bike type for deposit amount
    const bikeType = await dbAdmin.query.bikeTypes.findFirst({
      columns: { depositAmount: true },
      where: and(eq(bikeTypes.id, bikeTypeId), eq(bikeTypes.orgId, orgId)),
    });

    if (!bikeType) {
      return apiError("Bike type not found", 404);
    }

    // Check for existing active rental
    const existingRental = await dbAdmin.query.bikeRentals.findFirst({
      columns: { id: true },
      where: and(
        eq(bikeRentals.memberId, user.id),
        eq(bikeRentals.year, year),
        eq(bikeRentals.orgId, orgId),
        notInArray(bikeRentals.status, ["returned", "cancelled"]),
      ),
    });

    if (existingRental) {
      return apiError("You already have an active bike reservation", 409);
    }

    // Check waiver status
    const waiverDoc = await dbAdmin.query.documents.findFirst({
      columns: { id: true },
      where: and(eq(documents.documentType, "bike_waiver"), eq(documents.isActive, true), eq(documents.orgId, orgId)),
    });

    let waiverSigned = false;
    let waiverDocId: string | null = null;

    if (waiverDoc) {
      const signature = await dbAdmin.query.documentSignatures.findFirst({
        columns: { id: true },
        where: and(eq(documentSignatures.documentId, waiverDoc.id), eq(documentSignatures.userId, user.id)),
      });

      waiverSigned = !!signature;
      waiverDocId = waiverDoc.id;
    }

    // Create rental
    const [rental] = await dbAdmin
      .insert(bikeRentals)
      .values({
        memberId: user.id,
        typeId: bikeTypeId,
        year,
        status: waiverSigned ? "pending_payment" : "pending_waiver",
        depositAmount: bikeType.depositAmount,
        waiverSignedAt: waiverSigned ? new Date().toISOString() : null,
        waiverDocumentId: waiverSigned ? waiverDocId : null,
        orgId,
      })
      .returning({ id: bikeRentals.id, status: bikeRentals.status });

    return apiSuccess(
      {
        id: rental.id,
        status: rental.status,
        depositAmount: bikeType.depositAmount,
        waiverSigned,
      },
      201,
    );
  } catch (error) {
    logError(error, { action: "member/bikes" });
    return apiError("Failed to reserve bike", 500);
  }
}
