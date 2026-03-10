"use server";

import { and, desc, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { caravans, caravanVehicles } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createCaravan(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireAdminContext();

      await db.insert(caravans).values({
        name: formData.get("name") as string,
        year: new Date().getFullYear(),
        departureDate: formData.get("departure_date") as string,
        departureTime: (formData.get("departure_time") as string) || null,
        meetingPoint: (formData.get("meeting_point") as string) || null,
        notes: (formData.get("notes") as string) || null,
        createdBy: profileId,
        orgId,
      });

      invalidate.adminCaravans();
    },
    { action: "createCaravan" },
  );
}

export async function updateCaravan(caravanId: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(caravans)
        .set({
          name: formData.get("name") as string,
          departureDate: formData.get("departure_date") as string,
          departureTime: (formData.get("departure_time") as string) || null,
          meetingPoint: (formData.get("meeting_point") as string) || null,
          notes: (formData.get("notes") as string) || null,
        })
        .where(and(eq(caravans.id, caravanId), eq(caravans.orgId, orgId)));

      invalidate.adminCaravans();
    },
    { action: "updateCaravan" },
  );
}

export async function deleteCaravan(caravanId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(caravans)
        .set({ isActive: false })
        .where(and(eq(caravans.id, caravanId), eq(caravans.orgId, orgId)));

      invalidate.adminCaravans();
    },
    { action: "deleteCaravan" },
  );
}

export async function addVehicleToCaravan(caravanId: string, offerId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      // Get current max position
      const existing = await db
        .select({ position: caravanVehicles.position })
        .from(caravanVehicles)
        .where(and(eq(caravanVehicles.caravanId, caravanId), eq(caravanVehicles.orgId, orgId)))
        .orderBy(desc(caravanVehicles.position))
        .limit(1);

      const nextPosition = (existing[0]?.position ?? 0) + 1;

      await db.insert(caravanVehicles).values({
        caravanId,
        rideshareOfferId: offerId,
        position: nextPosition,
        orgId,
      });

      invalidate.adminCaravans();
    },
    { action: "addVehicleToCaravan" },
  );
}

export async function removeVehicleFromCaravan(vehicleId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db.delete(caravanVehicles).where(and(eq(caravanVehicles.id, vehicleId), eq(caravanVehicles.orgId, orgId)));

      invalidate.adminCaravans();
    },
    { action: "removeVehicleFromCaravan" },
  );
}

export async function reorderVehicle(vehicleId: string, newPosition: number) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await db
        .update(caravanVehicles)
        .set({ position: newPosition })
        .where(and(eq(caravanVehicles.id, vehicleId), eq(caravanVehicles.orgId, orgId)));

      invalidate.adminCaravans();
    },
    { action: "reorderVehicle" },
  );
}
