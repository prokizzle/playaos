// app/admin/givebutter/page.tsx
import { PageHeader } from "@playaos/ui";
import { playaos } from "@/lib/playaos/client";
import { getSession } from "@/lib/playaos/session";
import { DiscountCodeForm } from "./_components/DiscountCodeForm";
import { TicketForm } from "./_components/TicketForm";

export const dynamic = "force-dynamic";

// The api-client return types for givebutter are `unknown[]` (0.11.0).
// We treat shapes loosely until PlayaOS exports the types.
type GivebutterCampaign = {
  id: number;
  name?: string;
};
type DiscountCode = {
  id?: number;
  code?: string;
  type?: string;
  amount?: number;
  active?: boolean;
};

export default async function GivebutterPage() {
  const ctx = await getSession();
  const token = ctx?.session.accessToken ?? "";

  const campaigns = (await playaos.admin.givebutter.campaigns
    .list({ accessToken: token })
    .catch(() => [])) as unknown as GivebutterCampaign[];

  // Fetch discount codes for all campaigns (sequential — few campaigns).
  const codesByCampaign = new Map<number, DiscountCode[]>();
  for (const c of campaigns) {
    const codes = (await playaos.admin.givebutter.campaigns.discountCodes
      .list(c.id, { accessToken: token })
      .catch(() => [])) as unknown as DiscountCode[];
    codesByCampaign.set(c.id, codes);
  }

  return (
    <div>
      <PageHeader
        title="Givebutter"
        className="mb-6"
        titleClassName="font-bold text-2xl text-court"
      />

      {campaigns.length === 0 ? (
        <p className="text-court/40">No Givebutter campaigns configured.</p>
      ) : (
        <div className="space-y-6">
          {campaigns.map((c) => (
            <div key={c.id} className="card border border-court/15 bg-white">
              <div className="card-body">
                <h2 className="card-title text-base">
                  {c.name ?? `Campaign #${c.id}`}
                </h2>

                {/* Discount codes */}
                <div className="mt-2">
                  <h3 className="text-sm font-medium text-court/50">Discount codes</h3>
                  {codesByCampaign.get(c.id)?.length ? (
                    <div className="mt-1 overflow-x-auto">
                      <table className="table table-xs">
                        <thead>
                          <tr>
                            <th>Code</th>
                            <th>Type</th>
                            <th>Amount</th>
                            <th>Active</th>
                          </tr>
                        </thead>
                        <tbody>
                          {codesByCampaign.get(c.id)?.map((d, i) => (
                            <tr key={i}>
                              <td className="font-mono">{d.code}</td>
                              <td>{d.type}</td>
                              <td>{d.amount}</td>
                              <td>{d.active ? "✓" : "—"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-court/40 text-xs mt-1">No discount codes</p>
                  )}
                  <DiscountCodeForm campaignId={c.id} />
                </div>

                {/* New ticket */}
                <div className="mt-3 pt-3 border-t border-court/10">
                  <h3 className="text-sm font-medium text-court/50">Create ticket</h3>
                  <TicketForm campaignId={c.id} />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
