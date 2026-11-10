import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getOrgName } from "@playa-os/portal-data/config/org-branding";
import { ensureResolvedWidgetId, getRvAddonTierKey, resolveWidgetId } from "@playa-os/portal-data/contracts";
import { isDemoMode } from "@playa-os/portal-data/demo-mode";
import { fetchGateCheckInput } from "@playa-os/portal-data/gates/server";
import { Card } from "@playaos/ui-kit";
import { BatteryCharging, CheckCircle, Droplet, Info, PlugZap, Waves } from "lucide-react";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import { formatCurrency, GIVEBUTTER_CHECKOUT_HELP, RV_FEES } from "@/lib/content";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";
import { toResolvedReadScope } from "@/lib/resolved-read-scope";

import { loadRvFeeWidgets } from "./queries";

const PAGE_TITLE = "Pay RV Placement Fee";

export default async function PayRvFeesPage() {
  const { profileId, orgId, role } = await requireOrgContext();
  // The scope this page renders (ADR-132): a published event, or the configured camp year. Never the
  // server clock. It can be the year's sole event with nothing selected, so the feature guard checks
  // the event actually loaded (the org's own features on the annual path), before any RV read.
  const scope = await getRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  await requireEventFeatureInScope("ShelterManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="mx-auto max-w-3xl space-y-8">
        <h1 className="font-bold text-3xl">{PAGE_TITLE}</h1>
        <MemberScopeUnavailable scope={scope} action="/member/pay-rv-fees" />
      </div>
    );
  }
  const selectedEvent = scope.kind === "event" ? scope.event : undefined;
  const readScope = toResolvedReadScope(scope);

  // RV ownership and payment come from the gates readiness input, so this page and the member's
  // gates agree in every scope (playa-0i3qp.11.4.8). Only the shelter's owner owes the fee.
  const [campName, gateInput, { widgets, givebutterAccountId }] = await Promise.all([
    getOrgName(orgId),
    fetchGateCheckInput(profileId, orgId, readScope),
    loadRvFeeWidgets(orgId, readScope),
  ]);
  const hasPaidRvDues = gateInput.hasPaidRvDues === true;
  const hasRV = gateInput.ownsRvShelter === true;
  const rvAmperage = gateInput.rvAmperage ?? null;

  // Resolve the RV add-on widget based on shelter amperage
  const rvTierKey = getRvAddonTierKey(rvAmperage);
  const rvWidgetId = hasRV ? resolveWidgetId(widgets, "rv_addon", rvTierKey) : null;
  if (rvWidgetId) ensureResolvedWidgetId(rvWidgetId);
  // Keyed by scope: an event switch on this route remounts the checkout widget.
  const scopeToken = eventScopeToken(scope);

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
        <h1 className="font-bold text-3xl">{PAGE_TITLE}</h1>
        <p className="text-base-content/60">
          {selectedEvent
            ? `Pay your RV/trailer hookup fee for ${campName} ${selectedEvent.name}`
            : `Pay your RV/trailer hookup fee for ${campName} ${scope.year}`}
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
                    rvAmperage === option.amps ? "border-primary bg-primary/5" : "border-base-300"
                  }`}
                >
                  <div className="flex items-baseline justify-between">
                    <span className="font-semibold">
                      {option.amps} AMP
                      {rvAmperage === option.amps && <span className="badge badge-primary badge-sm ml-2">Your RV</span>}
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
              <GivebutterWidget key={scopeToken} widgetId={rvWidgetId} accountId={givebutterAccountId} />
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
