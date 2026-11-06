import { Suspense } from "react";

import { notFound, redirect } from "next/navigation";

import { getEventVendorPaymentSummary } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Card, StatCard } from "@playaos/ui-kit";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { financeScopeActor } from "@/lib/finance-event-scope";
import {
  eventScopeToken,
  getRequestEventScope,
  type RenderableEventScope,
  type RequestEventScope,
} from "@/lib/request-event-scope";

import { createVendor } from "./actions";
import type { VendorTableRow } from "./types";
import { SERVICE_TYPES, serviceTypeLabels, VENDOR_TYPES } from "./types";
import { VendorFilters } from "./vendor-filters";
import { VendorForm } from "./vendor-form";
import { VendorsTable } from "./vendors-table";

async function createVendorFormAction(formData: FormData) {
  "use server";
  await createVendor(formData);
}

/** A vendor's non-cancelled payments for the rendered scope. */
interface PaymentTotals {
  paid: number;
  due: number;
  total: number;
  count: number;
  hasOverdue: boolean;
}

const NO_PAYMENTS: PaymentTotals = { paid: 0, due: 0, total: 0, count: 0, hasOverdue: false };

export default async function AdminVendorsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const params = await searchParams;
  const rawTypeFilter = params.type ?? "all";
  const typeFilter =
    rawTypeFilter === "all" || (VENDOR_TYPES as readonly string[]).includes(rawTypeFilter) ? rawTypeFilter : "all";

  const { orgId, profileId, role } = await requireOrgContext();
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const actor = financeScopeActor({ orgId, profileId, role }, hasFinance);
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = await getRequestEventScope(actor, "manage");
  await requireEventFeatureInScope("VendorManagement", orgId, scope.kind === "event" ? scope.event.id : null);

  return <VendorsContent actor={actor} scope={scope} typeFilter={typeFilter} />;
}

function VendorsHeader({ subtitle }: { subtitle: string }) {
  return (
    <div>
      <h1 className="font-bold text-3xl">Vendors</h1>
      <p className="text-base-content/60">{subtitle}</p>
    </div>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({ scope }: { scope: Exclude<RequestEventScope, { kind: "event" | "annual" }> }) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <VendorsHeader subtitle="Manage vendor contracts and payments" />
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action="/admin/vendors" />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <VendorsHeader subtitle="Manage vendor contracts and payments" />
      <Card>
        <p className="text-base-content/60">
          {scope.reason === "undated_event"
            ? "This event has no dates or camp year — set its dates to manage vendors."
            : "No active camp year — set one in Bookkeeping to manage vendors."}
        </p>
      </Card>
    </div>
  );
}

/** Quotes for the rendered scope: the event's own (event path) or the year's event-less quotes (annual). */
async function loadQuotes(orgId: string, scope: RenderableEventScope, vendorIds: string[]) {
  const scopePredicate =
    scope.kind === "event"
      ? eq(vendorQuotes.eventId, scope.event.id)
      : and(eq(vendorQuotes.year, scope.year), isNull(vendorQuotes.eventId));
  return dbAdmin
    .select({ vendorId: vendorQuotes.vendorId, quoteAmount: vendorQuotes.quoteAmount })
    .from(vendorQuotes)
    .where(and(eq(vendorQuotes.orgId, orgId), inArray(vendorQuotes.vendorId, vendorIds), scopePredicate));
}

/**
 * Payment totals per vendor for the rendered scope. The event path reads the event's payment
 * summary only, so a same-year event's payments never count; the annual path reads event-less rows.
 */
async function loadPaymentTotals(
  orgId: string,
  scope: RenderableEventScope,
  vendorIds: string[],
): Promise<Map<string, PaymentTotals>> {
  const totals = new Map<string, PaymentTotals>();
  if (scope.kind === "event") {
    const summary = await getEventVendorPaymentSummary(orgId, scope.event.id);
    for (const row of summary) {
      const paid = Number(row.paidAmount);
      const due = Number(row.outstandingAmount);
      totals.set(row.vendorId, {
        paid,
        due,
        total: paid + due,
        count: row.paidCount + row.pendingCount + row.overdueCount,
        hasOverdue: row.overdueCount > 0,
      });
    }
    return totals;
  }

  const rows = await dbAdmin
    .select({ vendorId: vendorPayments.vendorId, amount: vendorPayments.amount, status: vendorPayments.status })
    .from(vendorPayments)
    .where(
      and(eq(vendorPayments.orgId, orgId), inArray(vendorPayments.vendorId, vendorIds), isNull(vendorPayments.eventId)),
    );
  for (const p of rows) {
    if (p.status === "cancelled") continue;
    const amount = Number(p.amount);
    const prev = totals.get(p.vendorId) ?? NO_PAYMENTS;
    const isDue = p.status === "pending" || p.status === "overdue";
    totals.set(p.vendorId, {
      paid: prev.paid + (p.status === "paid" ? amount : 0),
      due: prev.due + (isDue ? amount : 0),
      total: prev.total + amount,
      count: prev.count + 1,
      hasOverdue: prev.hasOverdue || p.status === "overdue",
    });
  }
  return totals;
}

export async function VendorsContent({
  actor,
  scope,
  typeFilter,
}: {
  actor: EventAccessActor;
  scope: RequestEventScope;
  typeFilter: string;
}) {
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} />;

  const { orgId } = actor;
  const currentYear = scope.year;
  const scopeToken = eventScopeToken(scope);
  const detailQuery = scope.kind === "event" ? `?eventId=${encodeURIComponent(scope.event.id)}` : "";

  // The vendor roster is year-scoped (vendors has no event_id): the rendered scope's year.
  const vendorBaseRows = await dbAdmin
    .select({
      id: vendors.id,
      name: vendors.name,
      vendorType: vendors.vendorType,
      serviceType: vendors.serviceType,
    })
    .from(vendors)
    .where(and(eq(vendors.year, currentYear), eq(vendors.orgId, orgId)))
    .orderBy(asc(vendors.name));

  const vendorIds = vendorBaseRows.map((v) => v.id);
  const [quoteRows, paymentTotals] =
    vendorIds.length > 0
      ? await Promise.all([loadQuotes(orgId, scope, vendorIds), loadPaymentTotals(orgId, scope, vendorIds)])
      : [[], new Map<string, PaymentTotals>()];

  const quoteByVendor = new Map(quoteRows.map((q) => [q.vendorId, q.quoteAmount]));

  let rows: VendorTableRow[] = vendorBaseRows.map((v) => {
    const payments = paymentTotals.get(v.id) ?? NO_PAYMENTS;
    const rawQuote = quoteByVendor.get(v.id);
    const quoteAmount = rawQuote != null ? Number(rawQuote) : null;
    const base = quoteAmount ?? payments.total;
    const percentPaid = base > 0 ? Math.round((payments.paid / base) * 100) : 0;

    return {
      id: v.id,
      href: `/admin/vendors/${v.id}${detailQuery}`,
      name: v.name,
      vendor_type: v.vendorType,
      service_type: v.serviceType,
      quote_amount: quoteAmount,
      total_paid: payments.paid,
      total_due: payments.due,
      percent_paid: percentPaid,
      has_overdue: payments.hasOverdue,
      payment_count: payments.count,
    };
  });

  if (typeFilter !== "all") {
    rows = rows.filter((r) => r.vendor_type === typeFilter);
  }

  const stats = {
    totalVendors: rows.length,
    totalQuoted: rows.reduce((sum, r) => sum + (r.quote_amount ?? 0), 0),
    totalPaid: rows.reduce((sum, r) => sum + r.total_paid, 0),
    totalDue: rows.reduce((sum, r) => sum + r.total_due, 0),
  };

  return (
    <div className="space-y-6">
      <VendorsHeader
        subtitle={
          scope.kind === "event"
            ? `Manage vendor contracts and payments for ${scope.event.name}`
            : `Manage vendor contracts and payments for ${currentYear}`
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard value={stats.totalVendors} label="Vendors" bodyClassName="p-4" />
        <StatCard
          variant="info"
          value={`$${stats.totalQuoted.toLocaleString()}`}
          label="Quoted"
          valueClassName="text-info"
          bodyClassName="p-4"
        />
        <StatCard
          variant="success"
          value={`$${stats.totalPaid.toLocaleString()}`}
          label="Paid"
          valueClassName="text-success"
          bodyClassName="p-4"
        />
        <StatCard
          variant="warning"
          value={`$${stats.totalDue.toLocaleString()}`}
          label="Balance Due"
          valueClassName="text-warning"
          bodyClassName="p-4"
        />
      </div>

      {/* Filters + Add Vendor. The year follows the event scope (switch events with the picker). */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Suspense>
          <VendorFilters years={[currentYear]} currentYear={currentYear} currentType={typeFilter} />
        </Suspense>
        {/* Keyed by scope: switching events remounts the form, so a draft for one event can never
            be submitted with the next event's token. */}
        <VendorForm
          key={scopeToken}
          serviceTypes={SERVICE_TYPES}
          serviceTypeLabels={serviceTypeLabels}
          scope={scopeToken}
          createAction={createVendorFormAction}
        />
      </div>

      <Card noPadding>
        {rows.length > 0 ? (
          <VendorsTable vendors={rows} />
        ) : (
          <div className="py-8 text-center text-base-content/60">No vendors found. Add a vendor to get started.</div>
        )}
      </Card>
    </div>
  );
}
