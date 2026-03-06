import { and, eq, inArray } from "drizzle-orm";
import { BatteryCharging, CheckCircle, Droplet, Info, PlugZap, Waves } from "lucide-react";

import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { getCampBranding } from "@/config/camp";
import { requireOrgContext } from "@/lib/auth/clerk";
import { getCampInfo } from "@/lib/cms";
import { formatCurrency, GIVEBUTTER_CHECKOUT_HELP, RV_FEES } from "@/lib/content";
import { ensureResolvedWidgetId, getRvAddonTierKey, resolveWidgetId, type WidgetConfig } from "@/lib/contracts";
import { RV_SHELTER_TYPES } from "@/lib/contracts/shelters";
import { db } from "@/lib/drizzle";
import { givebutterWidgets, memberDuesStatus, shelters } from "@/lib/drizzle/schema/schema";

export default async function PayRvFeesPage() {
  const camp = getCampBranding();
  const { profileId, orgId } = await requireOrgContext();
  const [campInfo] = await Promise.all([getCampInfo()]);

  const year = new Date().getFullYear();

  // Get dues payment status
  const [duesStatusRow] = await db
    .select({ hasPaidRvDues: memberDuesStatus.hasPaidRvDues })
    .from(memberDuesStatus)
    .where(eq(memberDuesStatus.userId, profileId))
    .limit(1);

  const hasPaidRvDues = duesStatusRow?.hasPaidRvDues === true;

  // Check if user OWNS an RV shelter (matches gate system logic in src/lib/gates/server.ts)
  const rvShelterRow = await db
    .select({ id: shelters.id, rvAmperage: shelters.rvAmperage })
    .from(shelters)
    .where(
      and(
        eq(shelters.ownerUserId, profileId),
        inArray(shelters.shelterType, RV_SHELTER_TYPES),
        eq(shelters.year, year),
        eq(shelters.orgId, orgId),
      ),
    )
    .limit(1);

  const rvShelter = rvShelterRow[0] ?? null;
  const hasRV = !!rvShelter;

  // Fetch active Givebutter widget configs for the current year
  const widgetRows = await db
    .select({
      id: givebutterWidgets.id,
      category: givebutterWidgets.category,
      tierKey: givebutterWidgets.tierKey,
      widgetId: givebutterWidgets.widgetId,
      label: givebutterWidgets.label,
      isActive: givebutterWidgets.isActive,
      year: givebutterWidgets.year,
    })
    .from(givebutterWidgets)
    .where(
      and(eq(givebutterWidgets.year, year), eq(givebutterWidgets.isActive, true), eq(givebutterWidgets.orgId, orgId)),
    );

  const widgets: WidgetConfig[] = widgetRows.map((w) => ({
    id: w.id,
    category: w.category as WidgetConfig["category"],
    tier_key: w.tierKey,
    widget_id: w.widgetId,
    label: w.label ?? null,
    is_active: w.isActive,
    year: w.year,
  }));

  // Resolve the RV add-on widget based on shelter amperage
  const rvTierKey = getRvAddonTierKey(rvShelter?.rvAmperage ?? null);
  const rvWidgetId = hasRV ? resolveWidgetId(widgets, "rv_addon", rvTierKey) : null;
  if (rvWidgetId) ensureResolvedWidgetId(rvWidgetId);

  // Resolve CMS display content with hardcoded fallbacks
  const rvFees = {
    description: campInfo?.rvFees?.description ?? RV_FEES.description,
    warning: campInfo?.rvFees?.warning ?? RV_FEES.warning,
    options:
      campInfo?.rvFees?.options && campInfo.rvFees.options.length > 0
        ? campInfo.rvFees.options.map((o) => ({ amps: o.amps, amount: o.amount, description: o.description ?? "" }))
        : [...RV_FEES.options],
  };
  const checkoutHelp = {
    title: campInfo?.givebutterCheckoutHelp?.title ?? GIVEBUTTER_CHECKOUT_HELP.title,
    steps:
      campInfo?.givebutterCheckoutHelp?.steps && campInfo.givebutterCheckoutHelp.steps.length > 0
        ? campInfo.givebutterCheckoutHelp.steps.map((s) => s.text)
        : [...GIVEBUTTER_CHECKOUT_HELP.steps],
    rvNote: campInfo?.givebutterCheckoutHelp?.rvNote ?? GIVEBUTTER_CHECKOUT_HELP.rvNote,
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Pay RV Placement Fee</h1>
        <p className="text-base-content/60">
          Pay your RV/trailer hookup fee for {camp.name} {year}
        </p>
      </div>

      {/* Already paid */}
      {hasPaidRvDues && (
        <div className="alert alert-success">
          <CheckCircle className="h-5 w-5" />
          <span>Your RV placement fee is paid. Thank you!</span>
        </div>
      )}

      {/* No RV registered */}
      {!hasRV && (
        <div className="alert alert-info">
          <Info className="h-5 w-5" />
          <div>
            <p className="font-semibold">No RV registered</p>
            <p className="text-sm">
              You need to register your RV/trailer before paying the placement fee.{" "}
              <a href="/member/shelter" className="link font-medium">
                Go to Shelter page
              </a>
            </p>
          </div>
        </div>
      )}

      {/* What Your RV Fee Covers */}
      {hasRV && (
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title">What Your RV Fee Covers</h2>
            <p className="text-base-content/60 text-sm">{rvFees.description}</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <RvPerkItem icon={<PlugZap className="h-5 w-5" />} label="Electricity Hookup" />
              <RvPerkItem icon={<Droplet className="h-5 w-5" />} label="Water Refills" />
              <RvPerkItem icon={<Waves className="h-5 w-5" />} label="Grey/Black Pumping" />
              <RvPerkItem icon={<BatteryCharging className="h-5 w-5" />} label="Cable Routing" />
            </div>
          </div>
        </div>
      )}

      {/* Your RV Setup — amperage card with fee amounts */}
      {hasRV && !hasPaidRvDues && (
        <>
          <div className="card bg-base-100 shadow">
            <div className="card-body">
              <h2 className="card-title">Your RV Setup</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {rvFees.options.map((option) => (
                  <div
                    key={option.amps}
                    className={`rounded-lg border p-4 ${
                      rvShelter?.rvAmperage === option.amps ? "border-primary bg-primary/5" : "border-base-300"
                    }`}
                  >
                    <div className="flex items-baseline justify-between">
                      <span className="font-semibold">
                        {option.amps} AMP
                        {rvShelter?.rvAmperage === option.amps && (
                          <span className="badge badge-primary badge-sm ml-2">Your RV</span>
                        )}
                      </span>
                      <span className="font-bold text-primary">{formatCurrency(option.amount)}</span>
                    </div>
                    <p className="mt-1 text-base-content/60 text-sm">{option.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Amperage warning */}
          <div className="alert alert-warning">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6 shrink-0 stroke-current"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
              />
            </svg>
            <span className="text-sm">{rvFees.warning}</span>
          </div>

          {/* Split with RV-mates */}
          <div className="rounded-lg border border-base-300 bg-base-200/50 p-4">
            <h3 className="font-semibold">Split with RV-mates</h3>
            <p className="mt-1 text-base-content/60 text-sm">
              This fee is split between all occupants of your RV/trailer. Coordinate with your RV-mates — only one
              payment is needed per RV.
            </p>
          </div>

          {/* Checkout Help */}
          <div className="collapse-arrow collapse border border-info/30 bg-info/5">
            <input type="checkbox" />
            <div className="collapse-title flex items-center gap-2 font-medium">
              <Info className="h-4 w-4 text-info" />
              {checkoutHelp.title}
            </div>
            <div className="collapse-content space-y-3 text-sm">
              <ol className="list-decimal space-y-1 pl-5">
                {checkoutHelp.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p className="text-base-content/70">{checkoutHelp.rvNote}</p>
            </div>
          </div>

          {/* Complete Payment */}
          {rvWidgetId && (
            <div className="card bg-base-100 shadow">
              <div className="card-body">
                <h2 className="card-title">Complete Payment</h2>
                <p className="mb-4 text-base-content/60 text-sm">
                  Your RV placement fee covers electricity, water, and waste services for the event.
                </p>
                <GivebutterWidget widgetId={rvWidgetId} />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function RvPerkItem({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg bg-base-200/50 p-3 text-center">
      <div className="text-primary">{icon}</div>
      <span className="text-xs">{label}</span>
    </div>
  );
}
