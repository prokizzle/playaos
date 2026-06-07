"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { upsertCampYear } from "@playa-os/portal-data/queries/camp-years";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { type VehiclePassStatus, vehiclePassStatusSchema } from "./vehicle-pass-statuses";

export async function updateVehiclePassStatus(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new ValidationError("No active camp year");

      const userId = formData.get("userId");
      if (typeof userId !== "string" || userId.trim().length === 0) {
        throw new ValidationError("User ID is required");
      }

      let status: VehiclePassStatus | null = null;
      const rawStatus = formData.get("status");
      if (typeof rawStatus === "string" && rawStatus.length > 0) {
        const parsed = vehiclePassStatusSchema.safeParse(rawStatus);
        if (!parsed.success) throw new ValidationError("Invalid vehicle pass status");
        status = parsed.data;
      }

      await upsertCampYear(userId, activeYear.year, orgId, {
        vehiclePassStatus: status,
      });

      invalidate.adminVehiclePasses();
    },
    { action: "updateVehiclePassStatus" },
  );
}
