// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { hasAdminRole } from "@/lib/auth/roles";
import { invalidate } from "@/lib/cache";
import { ConflictError, ForbiddenError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { GivebutterClient } from "@/lib/givebutter/client";
import { syncGivebutterCatalog } from "@/lib/givebutter/sync-catalog";
import { createServiceClient } from "@/lib/supabase/server";

export async function runCatalogSync(): Promise<Result<{ campaigns: number; items: number }>> {
  return withErrorHandling(
    async () => {
      await requireFinance();
      const result = await syncGivebutterCatalog();
      invalidate.settingsGivebutter();
      return { campaigns: result.campaigns.upserted, items: result.items.upserted };
    },
    { action: "runCatalogSync" },
  );
}

export interface SetActiveTierInput {
  tier: "base_dues";
  campaignId: number;
  itemId: number;
}

export async function setActiveTier(input: SetActiveTierInput): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireFinance();

      const admin = createServiceClient();
      const client = new GivebutterClient({ readonly: true });

      const campaign = await client.getCampaign(input.campaignId);
      if (campaign.status !== "active") {
        throw new ConflictError("Campaign is no longer active in Givebutter; re-run catalog sync");
      }

      unwrapMutation(
        await admin.from("givebutter_active_tier").upsert(
          {
            tier: input.tier,
            campaign_id: input.campaignId,
            item_id: input.itemId,
          },
          { onConflict: "tier" },
        ),
      );

      invalidate.settingsGivebutter();
    },
    { action: "setActiveTier" },
  );
}

async function requireFinance(): Promise<void> {
  await requireAuth();
  if (!(await hasAdminRole("finance"))) {
    throw new ForbiddenError("Finance admin access required");
  }
}
