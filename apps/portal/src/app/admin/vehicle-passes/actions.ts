"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { writeRenderedScopeFields } from "@/lib/write-rendered-scope";

import { type VehiclePassStatus, vehiclePassStatusSchema } from "./vehicle-pass-statuses";

export async function updateVehiclePassStatus(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();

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

      await writeRenderedScopeFields({ orgId, profileId, role }, formData.get("scope"), userId, {
        vehiclePassStatus: status,
      });

      invalidate.adminVehiclePasses();
    },
    { action: "updateVehiclePassStatus" },
  );
}
