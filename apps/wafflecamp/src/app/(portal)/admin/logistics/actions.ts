"use server";
import { invalidate } from "@/lib/cache";
import type { ShelterType } from "@/lib/contracts/shelters";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
export async function saveShelterSlotLimits(limits: Partial<Record<ShelterType, number>>) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).campSettings.update({ action: "slot_limits", limits });
      invalidate.adminLogistics();
      invalidate.adminShelters();
    },
    { action: "saveShelterSlotLimits" },
  );
}
