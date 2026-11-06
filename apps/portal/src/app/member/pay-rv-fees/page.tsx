import { dbAdmin } from "@playa-os/db/client";
import {
  duesPayments,
  givebutterIntegrations,
  givebutterWidgets,
  legacyCampYearDetails,
  payments,
  shelters,
} from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import {
  ensureResolvedWidgetId,
  getRvAddonTierKey,
  resolveWidgetId,
  type WidgetConfig,
} from "@playa-os/portal-data/contracts";
import { RV_SHELTER_TYPES } from "@playa-os/portal-data/contracts/shelters";
import { isDemoMode } from "@playa-os/portal-data/demo-mode";
import { Card } from "@playaos/ui-kit";
import { and, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { BatteryCharging, CheckCircle, Droplet, Info, PlugZap, Waves } from "lucide-react";

import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { formatCurrency, GIVEBUTTER_CHECKOUT_HELP, RV_FEES } from "@/lib/content";
import { requireEventFeature } from "@/lib/event-features";
import { getRequestEventContext } from "@/lib/request-event-context";

type EventScopedTable = typeof duesPayments | typeof givebutterWidgets;

/** Rows for the event, plus legacy event-less rows from the camp year it was backfilled from. */
function eventOrLegacyYear(table: EventScopedTable, eventId: string, legacySourceYear: number | null): SQL {
  const forEvent = eq(table.eventId, eventId);
  if (legacySourceYear === null) return forEvent;
  return or(forEvent, and(isNull(table.eventId), eq(table.year, legacySourceYear))) ?? forEvent;
}

export default async function PayRvFeesPage() {
  const { profileId, orgId, role } = await requireOrgContext();
  await requireEventFeature("ShelterManagement", "member");
  const campName = await getOrgName(orgId);
  const selectedEvent = await getRequestEventContext({ orgId, profileId, role }, "read_member_event", {
    allowEvent: (event) => event.status === "published",
  });
  if (!selectedEvent) {
    return (
      <div className="mx-auto max-w-3xl space-y-8">
        <Card title="Select an event">
          <p className="text-base-content/60">Choose a published event before viewing its RV fees.</p>
        </Card>
      </div>
    );
  }
  const eventYear = selectedEvent.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : new Date().getFullYear();

  // The backfilled main event inherits its source camp year's legacy RV payments and widgets,
  // which predate event attribution and still carry event_id NULL. No other event reads them.
  const legacyYear = await dbAdmin.query.legacyCampYearDetails.findFirst({
    where: and(eq(legacyCampYearDetails.orgId, orgId), eq(legacyCampYearDetails.eventId, selectedEvent.id)),
    columns: { sourceYear: true },
  });
  const legacySourceYear = legacyYear?.sourceYear ?? null;
  const duesScope = eventOrLegacyYear(duesPayments, selectedEvent.id, legacySourceYear);

  const [paidRvLine] = await dbAdmin
    .select({ id: duesPayments.id })
    .from(duesPayments)
    .innerJoin(payments, and(eq(payments.id, duesPayments.paymentId), eq(payments.orgId, duesPayments.orgId)))
    .where(
      and(
        eq(duesPayments.userId, profileId),
        eq(duesPayments.orgId, orgId),
        duesScope,
        inArray(duesPayments.duesType, ["rv_30amp", "rv_50amp"]),
        eq(duesPayments.refunded, false),
        eq(payments.paymentStatus, "succeeded"),
        isNull(payments.refundedAt),
      ),
    )
    .limit(1);

  const hasPaidRvDues = !!paidRvLine;

  const givebutterIntegration = await dbAdmin.query.givebutterIntegrations.findFirst({
    where: and(eq(givebutterIntegrations.orgId, orgId), eq(givebutterIntegrations.isActive, true)),
    columns: { widgetAccountId: true },
  });

  // Check if user OWNS an RV shelter (matches gate system logic in portal-data gates/server)
  const rvShelterRow = await dbAdmin
    .select({ id: shelters.id, rvAmperage: shelters.rvAmperage })
    .from(shelters)
    .where(
      and(
        eq(shelters.ownerUserId, profileId),
        inArray(shelters.shelterType, RV_SHELTER_TYPES),
        eq(shelters.eventId, selectedEvent.id),
        eq(shelters.orgId, orgId),
      ),
    )
    .limit(1);

  const rvShelter = rvShelterRow[0] ?? null;
  const hasRV = !!rvShelter;

  // Fetch active Givebutter widget configs for the selected event.
  const widgetRows = await dbAdmin
    .select({
      id: givebutterWidgets.id,
      category: givebutterWidgets.category,
      tierKey: givebutterWidgets.tierKey,
      widgetId: givebutterWidgets.widgetId,
      label: givebutterWidgets.label,
      isActive: givebutterWidgets.isActive,
      year: givebutterWidgets.year,
      eventId: givebutterWidgets.eventId,
    })
    .from(givebutterWidgets)
    .where(
      and(
        eq(givebutterWidgets.isActive, true),
        eq(givebutterWidgets.orgId, orgId),
        eventOrLegacyYear(givebutterWidgets, selectedEvent.id, legacySourceYear),
      ),
    );

  // Event-scoped widgets first, so they win over a legacy annual widget for the same tier.
  const orderedWidgetRows = [...widgetRows].sort((a, b) => Number(b.eventId !== null) - Number(a.eventId !== null));
  const widgets: WidgetConfig[] = orderedWidgetRows.map((w) => ({
    id: w.id,
    category: w.category as WidgetConfig["category"],
    tier_key: w.tierKey,
    widget_id: w.widgetId,
    label: w.label ?? null,
    is_active: w.isActive,
    year: w.year ?? eventYear,
  }));

  // Resolve the RV add-on widget based on shelter amperage
  const rvTierKey = getRvAddonTierKey(rvShelter?.rvAmperage ?? null);
  const rvWidgetId = hasRV ? resolveWidgetId(widgets, "rv_addon", rvTierKey) : null;
  if (rvWidgetId) ensureResolvedWidgetId(rvWidgetId);

  const rvFees = {
    description: RV_FEES.description,
    warning: RV_FEES.warning,
    options: [...RV_FEES.options],
  };
  const checkoutHelp = {
    title: GIVEBUTTER_CHECKOUT_HELP.title,
    steps: [...GIVEBUTTER_CHECKOUT_HELP.steps],
    rvNote: GIVEBUTTER_CHECKOUT_HELP.rvNote,
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="font-bold text-3xl">Pay RV Placement Fee</h1>
        <p className="text-base-content/60">
          Pay your RV/trailer hookup fee for {campName} {selectedEvent.name}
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
        <Card title="What Your RV Fee Covers">
          <p className="text-base-content/60 text-sm">{rvFees.description}</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <RvPerkItem icon={<PlugZap className="h-5 w-5" />} label="Electricity Hookup" />
            <RvPerkItem icon={<Droplet className="h-5 w-5" />} label="Water Refills" />
            <RvPerkItem icon={<Waves className="h-5 w-5" />} label="Grey/Black Pumping" />
            <RvPerkItem icon={<BatteryCharging className="h-5 w-5" />} label="Cable Routing" />
          </div>
        </Card>
      )}

      {/* Your RV Setup — amperage card with fee amounts */}
      {hasRV && !hasPaidRvDues && (
        <>
          <Card title="Your RV Setup">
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
          </Card>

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
          <Card title="Split with RV-mates">
            <p className="mt-1 text-base-content/60 text-sm">
              This fee is split between all occupants of your RV/trailer. Coordinate with your RV-mates — only one
              payment is needed per RV.
            </p>
          </Card>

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
          {rvWidgetId && !isDemoMode() && (
            <Card title="Complete Payment">
              <p className="mb-4 text-base-content/60 text-sm">
                Your RV placement fee covers electricity, water, and waste services for the event.
              </p>
              <GivebutterWidget widgetId={rvWidgetId} accountId={givebutterIntegration?.widgetAccountId ?? null} />
            </Card>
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
