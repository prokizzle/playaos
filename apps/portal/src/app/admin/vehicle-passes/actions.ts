"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { writeRenderedScopeFields } from "@/lib/write-rendered-scope";

import { type VehiclePassStatus, vehiclePassStatusSchema } from "./vehicle-pass-statuses";

// The page gates on hasAdminRole("operations"). Server Actions are independently callable POST
// endpoints, so the action re-checks it before scoping the delegate as an organizer.
export async function updateVehiclePassStatus(formData: FormData): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      if (!(await hasAdminRole("operations"))) throw new ForbiddenError("Operations role required");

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

      await writeRenderedScopeFields(
        delegatedScopeActor({ orgId, profileId, role }, true),
        formData.get("scope"),
        userId,
        {
          vehiclePassStatus: status,
        },
      );

      invalidate.adminVehiclePasses();
    },
    { action: "updateVehiclePassStatus" },
  );
}
