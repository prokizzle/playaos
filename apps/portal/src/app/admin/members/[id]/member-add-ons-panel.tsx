import { dbAdmin } from "@playa-os/db/client";
import { addOns, memberAddOns } from "@playa-os/db/schema";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { and, asc, eq } from "drizzle-orm";

import { MemberAddOnAttestationButton } from "./member-add-on-attestation-button";
import { setMemberAddOnAttestation } from "./member-add-ons-actions";

type AddOnStatus = "pending" | "purchased" | "refunded";

function statusBadge(status: AddOnStatus | null) {
  if (status === "purchased") {
    return <span className="badge badge-success badge-sm">Purchased</span>;
  }
  if (status === "refunded") {
    return <span className="badge badge-warning badge-sm">Refunded</span>;
  }
  if (status === "pending") {
    return <span className="badge badge-ghost badge-sm">Pending</span>;
  }
  return <span className="badge badge-outline badge-sm">—</span>;
}

interface MemberAddOnsPanelProps {
  memberId: string;
  orgId: string;
}

export async function MemberAddOnsPanel({ memberId, orgId }: MemberAddOnsPanelProps) {
  // Year is derived from the org's active camp year so we don't drift off the
  // server clock (admins frequently set up next year's add-ons before that
  // calendar year arrives, and pre-season setup must show the planning-year
  // add-ons). Fall back to the current server year only when no active year
  // is configured.
  const activeYear = await getActiveYear(orgId);
  const year = activeYear?.year ?? new Date().getFullYear();

  const [orgAddOns, memberRows] = await Promise.all([
    dbAdmin
      .select({
        id: addOns.id,
        name: addOns.name,
        displayName: addOns.displayName,
        isActive: addOns.isActive,
        countsForTierEligibility: addOns.countsForTierEligibility,
      })
      .from(addOns)
      .where(and(eq(addOns.orgId, orgId), eq(addOns.year, year)))
      .orderBy(asc(addOns.displayName)),
    dbAdmin
      .select({
        addOnId: memberAddOns.addOnId,
        status: memberAddOns.status,
      })
      .from(memberAddOns)
      .where(and(eq(memberAddOns.orgId, orgId), eq(memberAddOns.memberId, memberId), eq(memberAddOns.year, year))),
  ]);

  const statusByAddOn = new Map<string, AddOnStatus>(memberRows.map((row) => [row.addOnId, row.status as AddOnStatus]));

  if (orgAddOns.length === 0) {
    return (
      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Add-ons</h2>
          <p className="text-base-content/60 text-sm">
            No add-ons defined for this year. Configure add-ons in <span className="font-mono">Settings → Add-ons</span>
            .
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Add-ons</h2>
        <p className="text-base-content/60 text-sm">
          Mark member purchases and refunds for tier-eligibility add-ons. Status updates flow into pay-dues tier
          eligibility immediately.
        </p>
        <div className="mt-4 space-y-2">
          {orgAddOns.map((addOn) => {
            const status = statusByAddOn.get(addOn.id) ?? null;
            const isPurchased = status === "purchased";
            return (
              <div
                key={addOn.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-base-300 bg-base-200 p-3"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{addOn.displayName}</span>
                    {!addOn.isActive && <span className="badge badge-ghost badge-sm">Inactive</span>}
                    {addOn.countsForTierEligibility && <span className="badge badge-info badge-sm">Tier-gating</span>}
                  </div>
                  <div>{statusBadge(status)}</div>
                </div>
                <div className="flex items-center gap-2">
                  {isPurchased ? (
                    <MemberAddOnAttestationButton
                      memberId={memberId}
                      addOnId={addOn.id}
                      newStatus="refunded"
                      label="Mark refunded"
                      action={setMemberAddOnAttestation}
                    />
                  ) : (
                    <MemberAddOnAttestationButton
                      memberId={memberId}
                      addOnId={addOn.id}
                      newStatus="purchased"
                      label="Mark purchased"
                      action={setMemberAddOnAttestation}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
