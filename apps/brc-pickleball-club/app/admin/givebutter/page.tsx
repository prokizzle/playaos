// app/admin/givebutter/page.tsx
import { PageHeader } from "@playaos/ui";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getSession } from "@/lib/playaos/session";
import { DiscountCodeForm } from "./_components/DiscountCodeForm";
import { TicketForm } from "./_components/TicketForm";

export const dynamic = "force-dynamic";

const campaignSchema = z.array(
  z.object({
    id: z.preprocess(
      (value) => (typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value),
      z.number().int().positive().safe(),
    ),
    name: z.string().optional(),
    title: z.string().optional(),
  }),
);
const codesSchema = z.array(
  z.object({
    id: z.number().optional(),
    code: z.string(),
    type: z.string(),
    amount: z.number(),
    active: z.boolean().optional(),
  }),
);
type DiscountCode = z.infer<typeof codesSchema>[number];

export default async function GivebutterPage() {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) redirect("/member");
  const campaigns = await ctx.client.admin.givebutter.campaigns
    .list()
    .then((data) => campaignSchema.parse(data))
    .catch(() => null);
  const codesByCampaign = new Map<number, DiscountCode[] | null>();
  for (const campaign of campaigns ?? []) {
    const codes = await ctx.client.admin.givebutter.campaigns.discountCodes
      .list(campaign.id)
      .then((data) => codesSchema.parse(data))
      .catch(() => null);
    codesByCampaign.set(campaign.id, codes);
  }

  return (
    <div>
      <PageHeader title="Givebutter" className="mb-6" titleClassName="font-bold text-2xl text-court" />

      {campaigns === null ? (
        <p role="alert">
          Givebutter campaigns are unavailable. The provider may not be configured. Please reload to try again.
        </p>
      ) : campaigns.length === 0 ? (
        <p className="text-court/40">No Givebutter campaigns configured.</p>
      ) : (
        <div className="space-y-6">
          {campaigns.map((c) => (
            <div key={c.id} className="card border border-court/15 bg-white">
              <div className="card-body">
                <h2 className="card-title text-base">{c.name ?? c.title ?? `Campaign #${c.id}`}</h2>

                {/* Discount codes */}
                <div className="mt-2">
                  <h3 className="text-sm font-medium text-court/50">Discount codes</h3>
                  {codesByCampaign.get(c.id) === null ? (
                    <p role="alert">Discount codes are unavailable. Please reload to try again.</p>
                  ) : codesByCampaign.get(c.id)?.length ? (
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
                              <td>{d.active === undefined ? "Unknown" : d.active ? "✓" : "Inactive"}</td>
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
