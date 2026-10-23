"use server";
import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
export async function runCatalogSync() {
  return withErrorHandling(
    async () => {
      const result = await (await requirePlayaosFinance()).campSettings.catalogOperation({ action: "sync" });
      if (result.campaigns === undefined || result.items === undefined)
        throw new Error("Catalog sync returned no counts");
      invalidate.settingsGivebutter();
      return { campaigns: result.campaigns, items: result.items };
    },
    { action: "runCatalogSync" },
  );
}
export interface SetActiveTierInput {
  tier: "base_dues";
  campaignId: number;
  itemId: number;
}
export async function setActiveTier(input: SetActiveTierInput) {
  return withErrorHandling(
    async () => {
      await (await requirePlayaosFinance()).campSettings.catalogOperation({ action: "set_active_tier", ...input });
      invalidate.settingsGivebutter();
    },
    { action: "setActiveTier" },
  );
}
