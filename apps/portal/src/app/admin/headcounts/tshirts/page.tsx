import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { tshirtSizeTotals } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import { eq } from "drizzle-orm";
import { ArrowLeft, Shirt } from "lucide-react";
import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "T-Shirt Headcount | Admin",
  description: "T-shirt size breakdown for swag ordering",
};

export default async function TshirtHeadcountPage() {
  const { orgId } = await requireAdminContext();
  const sizes = await dbAdmin.select().from(tshirtSizeTotals).where(eq(tshirtSizeTotals.orgId, orgId));

  const rows = sizes ?? [];
  const total = rows.reduce((sum, r) => sum + (r.count ?? 0), 0);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/headcounts">
            <ArrowLeft className="h-4 w-4" />
            Headcounts
          </Link>
        </Button>
      </div>

      <div>
        <h1 className="flex items-center gap-2 font-bold text-3xl">
          <Shirt className="h-8 w-8" />
          T-Shirt Sizes
        </h1>
        <p className="text-base-content/60">Size breakdown for confirmed attending members</p>
      </div>

      {/* Summary stat */}
      <Card title="Summary">
        <div className="inline-block rounded-lg border border-base-300 p-4">
          <div className="font-bold text-2xl">{total}</div>
          <div className="text-base-content/60 text-sm">Total shirts needed</div>
        </div>
      </Card>

      {/* Size table */}
      <Card title="Size Breakdown" noPadding>
        {rows.length === 0 ? (
          <p className="px-6 py-8 text-center text-base-content/60">
            No t-shirt size data available. Members may not have selected sizes yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Size</th>
                  <th className="text-right">Count</th>
                  <th className="text-right">%</th>
                  <th>Distribution</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const count = row.count ?? 0;
                  const pct = total > 0 ? (count / total) * 100 : 0;
                  const isUnknown = row.size === "Not specified";
                  return (
                    <tr key={row.size} className={isUnknown ? "text-base-content/50" : ""}>
                      <td className="font-medium">
                        {isUnknown ? <span className="italic">{row.size}</span> : row.size}
                      </td>
                      <td className="text-right font-mono">{count}</td>
                      <td className="text-right font-mono text-sm">{pct.toFixed(0)}%</td>
                      <td>
                        <div className="h-4 w-full max-w-xs rounded-full bg-base-200">
                          <div
                            className={`h-4 rounded-full ${isUnknown ? "bg-base-content/20" : "bg-primary"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-base-300 border-t-2 font-semibold">
                  <td>Total</td>
                  <td className="text-right font-mono">{total}</td>
                  <td className="text-right font-mono text-sm">{total > 0 ? "100%" : "—"}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
