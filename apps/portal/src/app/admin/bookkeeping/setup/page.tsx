import Link from "next/link";
import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { feeTiers, pricingWindows } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import {
  YEAR_EVENT_AMBIGUOUS,
  YEAR_EVENT_ARCHIVED,
  YEAR_EVENT_OTHER_YEAR,
} from "@playa-os/portal-data/settings/camp-year-event-sync";
import { unverifiedImportedYears } from "@playa-os/portal-data/settings/camp-year-import-intent";
import { getPlanningYear } from "@playa-os/portal-data/settings/camp-year-lifecycle-reads";
import { Button } from "@playaos/ui-kit";
import { and, asc, eq } from "drizzle-orm";
import { Settings } from "lucide-react";
import type { Metadata } from "next";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { getYearEventScope } from "@/lib/request-event-scope";

import { feeTierScope, pricingWindowScope } from "../../settings/fees/fee-scope";
import { activateYear } from "../actions";
import { ActivateYearButton } from "../components/activate-year-button";
export const metadata: Metadata = {
  title: "Year Setup | Bookkeeping",
};

const UNRESOLVED_REASONS: Record<string, string> = {
  [YEAR_EVENT_AMBIGUOUS]: "several events claim this year",
  [YEAR_EVENT_ARCHIVED]: "its only event is archived",
  [YEAR_EVENT_OTHER_YEAR]: "its event belongs to another camp year",
};

export default async function YearSetupPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId, profileId, role } = await requireAdminContext();
  const planningYear = await getPlanningYear(orgId);

  if (!planningYear) {
    redirect("/admin/bookkeeping");
  }

  const year = planningYear.year;

  // ADR-132 (playa-0i3qp.11.2.65): readiness is checked on the event activation will link for the
  // planning year (or its annual rows when it has none yet), never the navigation's selected event.
  const scope = await getYearEventScope(financeScopeActor({ orgId, profileId, role }, hasFinance), "manage", year);
  if (scope.kind === "year_event_unresolved") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">{year} Setup</h1>
        <div className="alert alert-warning">
          <span>
            {year} is not linked to one event yet: {UNRESOLVED_REASONS[scope.blocker] ?? scope.blocker}. Resolve the{" "}
            {year} event before setting it up.
          </span>
        </div>
      </div>
    );
  }
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">{year} Setup</h1>
        <div className="alert alert-warning">
          <span>You do not have access to the {year} event, so its setup cannot be checked here.</span>
        </div>
      </div>
    );
  }
  if (scope.kind === "year_required") {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">{year} Setup</h1>
        <div className="alert alert-warning">
          <span>
            The {year} event has no dates or camp year. Set its dates before setting up {year}.
          </span>
        </div>
      </div>
    );
  }

  const [importedYears, tiers, windows] = await Promise.all([
    unverifiedImportedYears(dbAdmin, orgId),
    dbAdmin.query.feeTiers.findMany({
      where: and(eq(feeTiers.orgId, orgId), feeTierScope(scope)),
      orderBy: [asc(feeTiers.displayName)],
    }),
    dbAdmin.query.pricingWindows.findMany({
      where: and(eq(pricingWindows.orgId, orgId), pricingWindowScope(scope)),
      orderBy: [asc(pricingWindows.startsAt)],
    }),
  ]);
  const importUnverified = importedYears.includes(year);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">{year} Setup</h1>
        <p className="text-base-content/70">
          Prepare the {year} camp year. You can make it active now and finish the setup later.
          {planningYear.rolledFromYear && <> Rolled forward from {planningYear.rolledFromYear}.</>}
        </p>
      </div>

      <div className="card bg-base-200">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-lg">Fee Tiers</h2>
            {scope.kind === "event" && (
              <Button asChild variant="ghost" size="sm">
                <Link href={`/admin/settings/fees?eventId=${scope.event.id}`}>
                  <Settings className="h-4 w-4" />
                  Edit in Settings
                </Link>
              </Button>
            )}
          </div>

          {tiers.length === 0 ? (
            <div className="alert alert-warning mt-2">
              <span>
                No fee tiers configured for {year}.{" "}
                {scope.kind === "event"
                  ? "Add them before members pay. You can still make the year active without them."
                  : `Making ${year} active creates its event. Add fee tiers to it before members pay.`}
              </span>
            </div>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {tiers.map((tier) => (
                    <tr key={tier.id}>
                      <td>{tier.displayName}</td>
                      <td>${Number(tier.amount).toLocaleString()}</td>
                      <td>
                        <span className={`badge badge-sm ${tier.isActive ? "badge-success" : "badge-ghost"}`}>
                          {tier.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card bg-base-200">
        <div className="card-body">
          <div className="flex items-center justify-between">
            <h2 className="card-title text-lg">Pricing Windows</h2>
          </div>

          {windows.length === 0 ? (
            <p className="mt-2 text-base-content/60 text-sm">No pricing windows configured for {year}.</p>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Window</th>
                    <th>Start</th>
                    <th>End</th>
                    <th>Base Amount</th>
                    <th>Sliding Scale</th>
                  </tr>
                </thead>
                <tbody>
                  {windows.map((w) => (
                    <tr key={w.id}>
                      <td>{w.name}</td>
                      <td>{new Date(w.startsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td>
                      <td>{new Date(w.endsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</td>
                      <td>${Number(w.baseAmount).toLocaleString()}</td>
                      <td>
                        {w.minAmount && w.maxAmount
                          ? `$${Number(w.minAmount).toLocaleString()} – $${Number(w.maxAmount).toLocaleString()}`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="card border border-primary/30 bg-base-100">
        <div className="card-body">
          <h2 className="card-title text-lg">Make {year} the active year</h2>
          <p className="text-base-content/70 text-sm">
            Payments, Dues, Budget and Vendors will then use {year}. Its event is published only if it already has dates
            and a timezone.
          </p>
          <div className="card-actions mt-2">
            <ActivateYearButton year={year} importUnverified={importUnverified} actions={{ activateYear }} />
          </div>
        </div>
      </div>
    </div>
  );
}
