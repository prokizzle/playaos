import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, asc, eq, notInArray } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { bikeInventory, bikeRentals, bikeTypes, profiles } from "@/lib/drizzle/schema/schema";

const addBikeSchema = z.object({
  bikeId: z.string().min(1).max(20),
  typeId: z.string().uuid(),
  notes: z.string().max(500).optional().nullable(),
});

/**
 * GET /api/admin/bikes
 * Returns fleet status: all bikes with their type and current rental info.
 */
export async function GET(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const orgId = user.orgId;

    const [inventory, types] = await Promise.all([
      db.query.bikeInventory.findMany({
        where: eq(bikeInventory.orgId, orgId),
        orderBy: [asc(bikeInventory.bikeId)],
      }),
      db.query.bikeTypes.findMany({
        where: eq(bikeTypes.orgId, orgId),
      }),
    ]);

    // Use explicit join for rentals to avoid `with:` recursion issue
    const rentalsWithMembers = await db
      .select({
        id: bikeRentals.id,
        memberId: bikeRentals.memberId,
        bikeId: bikeRentals.bikeId,
        typeId: bikeRentals.typeId,
        status: bikeRentals.status,
        checkedOutAt: bikeRentals.checkedOutAt,
        memberName: profiles.name,
        memberEmail: profiles.email,
      })
      .from(bikeRentals)
      .leftJoin(profiles, eq(bikeRentals.memberId, profiles.id))
      .where(
        and(
          eq(bikeRentals.orgId, orgId),
          eq(bikeRentals.year, new Date().getFullYear()),
          notInArray(bikeRentals.status, ["returned", "cancelled"]),
        ),
      );

    const typeMap = new Map(types.map((t) => [t.id, t]));

    const fleet = inventory.map((bike) => {
      const bikeType = typeMap.get(bike.typeId);
      return {
        id: bike.id,
        bikeId: bike.bikeId,
        typeId: bike.typeId,
        typeName: bikeType?.name || "Unknown",
        status: bike.status,
        currentRenterId: bike.currentRenterId,
        notes: bike.notes,
        createdAt: bike.createdAt,
        updatedAt: bike.updatedAt,
      };
    });

    const activeRentals = rentalsWithMembers.map((r) => {
      return {
        id: r.id,
        memberId: r.memberId,
        memberName: r.memberName ?? "Unknown",
        memberEmail: r.memberEmail ?? "",
        bikeId: r.bikeId,
        typeId: r.typeId,
        status: r.status,
        checkedOutAt: r.checkedOutAt,
      };
    });

    const summary = {
      total: fleet.length,
      available: fleet.filter((b) => b.status === "available").length,
      rented: fleet.filter((b) => b.status === "rented").length,
      maintenance: fleet.filter((b) => b.status === "maintenance").length,
      retired: fleet.filter((b) => b.status === "retired").length,
    };

    return apiSuccess({
      fleet,
      activeRentals,
      bikeTypes: types,
      summary,
    });
  } catch (err) {
    logError(err, { action: "admin/bikes" });
    return apiError("Failed to fetch fleet status", 500);
  }
}

/**
 * POST /api/admin/bikes
 * Adds a new bike to the fleet inventory.
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    if (!["admin", "super_admin"].includes(user.role || "")) {
      return apiError("Admin access required", 403);
    }

    const body = await request.json();
    const validated = addBikeSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { bikeId, typeId, notes } = validated.data;
    const orgId = user.orgId;

    try {
      const [bike] = await db
        .insert(bikeInventory)
        .values({
          bikeId,
          typeId,
          notes: notes || null,
          orgId,
        })
        .returning({ id: bikeInventory.id, bikeId: bikeInventory.bikeId });

      return apiSuccess({ id: bike.id, bikeId: bike.bikeId }, 201);
    } catch (insertErr: unknown) {
      if (insertErr instanceof Error && insertErr.message.includes("unique")) {
        return apiError("A bike with this ID already exists", 409);
      }
      throw insertErr;
    }
  } catch (err) {
    logError(err, { action: "admin/bikes" });
    const message = err instanceof Error ? err.message : "Failed to add bike";
    return apiError(message, 500);
  }
}
