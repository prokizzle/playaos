// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { invalidate } from "@/lib/cache";
import type { ShelterType } from "@/lib/contracts/shelters";
import { ForbiddenError, requireAuth, unwrapMutation, withErrorHandling } from "@/lib/errors";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { SHELTER_SLOT_LIMITS_KEY, stringifyShelterSlotLimits } from "@/lib/settings/shelter-slot-limits";
import { createServiceClient } from "@/lib/supabase/server";

export async function saveShelterSlotLimits(limits: Partial<Record<ShelterType, number>>) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
      if (!isAdmin) {
        throw new ForbiddenError("Admin access required");
      }

      const value = stringifyShelterSlotLimits(limits);
      unwrapMutation(
        await supabase.from("camp_settings").upsert(
          {
            key: SHELTER_SLOT_LIMITS_KEY,
            value,
            description:
              "JSON map of shelter_type -> max slot count for current-year shelters. Edited from Admin → Logistics.",
          },
          { onConflict: "key" },
        ),
      );

      invalidate.adminLogistics();
      invalidate.adminShelters();
    },
    { action: "saveShelterSlotLimits" },
  );
}
