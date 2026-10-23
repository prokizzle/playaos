import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { hasAdminRole } from "@/lib/auth/roles";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";

import { runCatalogSync, setActiveTier } from "./actions";
import { SyncButton } from "./sync-button";
import { TierPicker } from "./tier-picker";

export const dynamic = "force-dynamic";

export default async function GivebutterSettingsPage() {
  if (!(await hasAdminRole("finance"))) redirect("/admin");
  const data = await (await requirePlayaosFinance()).campSettings.catalog();
  const campaigns = data.campaigns;
  const items = data.items.map((row) => ({ ...row, campaign_id: row.campaignId }));
  const activeTier = data.activeTier
    ? { tier: data.activeTier.tier, campaign_id: data.activeTier.campaignId, item_id: data.activeTier.itemId }
    : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Givebutter Settings" subtitle="Catalog cache and active-tier configuration." />

      <section className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title">Catalog</h2>
        </div>
        <div className="card-body space-y-3">
          <p className="text-base-content/70 text-sm">
            {campaigns?.length ?? 0} campaigns, {items?.length ?? 0} ticket items cached.
          </p>
          <SyncButton actions={{ runCatalogSync }} />
        </div>
      </section>

      <section className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title">Base Dues tier</h2>
        </div>
        <div className="card-body">
          <TierPicker
            actions={{ setActiveTier }}
            activeTier={activeTier ?? null}
            campaigns={campaigns ?? []}
            items={items ?? []}
          />
        </div>
      </section>
    </div>
  );
}
