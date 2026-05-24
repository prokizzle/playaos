import { Suspense } from "react";

import { redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { campYears, vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveYear, getPlanningYear } from "@playa-os/portal-data/queries/active-year";
import { NoActiveYearBanner } from "@playa-os/portal-ui/admin/no-active-year-banner";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq, inArray } from "drizzle-orm";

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

export default async function AdminVendorsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; type?: string }>;
}) {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const params = await searchParams;
  const rawTypeFilter = params.type ?? "all";
  const typeFilter =
    rawTypeFilter === "all" || (VENDOR_TYPES as readonly string[]).includes(rawTypeFilter) ? rawTypeFilter : "all";

  const { orgId } = await requireOrgContext();

  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    const planningYear = await getPlanningYear(orgId);
    return (
      <div className="container space-y-6 py-6">
        <h1 className="font-bold text-2xl">Vendors</h1>
        <NoActiveYearBanner hasPlanningYear={!!planningYear} />
      </div>
    );
  }

  const requestedYear = params.year && /^\d+$/.test(params.year) ? Number(params.year) : Number.NaN;
  const currentYear = Number.isFinite(requestedYear) ? requestedYear : activeYear.year;

  // Fetch camp years for the filter dropdown
  const campYearsRows = await db
    .select({ year: campYears.year })
    .from(campYears)
    .where(eq(campYears.orgId, orgId))
    .orderBy(asc(campYears.year));

  const years = campYearsRows.map((cy) => cy.year);
  if (!years.includes(currentYear)) {
    years.unshift(currentYear);
  }

  // Fetch vendors for the selected year using db.select to avoid TypeScript recursion
  const vendorBaseRows = await db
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

  // Fetch quotes and payments separately
  const [quoteRows, paymentRows] =
    vendorIds.length > 0
      ? await Promise.all([
          db
            .select({ vendorId: vendorQuotes.vendorId, quoteAmount: vendorQuotes.quoteAmount })
            .from(vendorQuotes)
            .where(
              and(
                inArray(vendorQuotes.vendorId, vendorIds),
                eq(vendorQuotes.year, currentYear),
                eq(vendorQuotes.orgId, orgId),
              ),
            ),
          db
            .select({
              vendorId: vendorPayments.vendorId,
              id: vendorPayments.id,
              amount: vendorPayments.amount,
              status: vendorPayments.status,
            })
            .from(vendorPayments)
            .where(and(inArray(vendorPayments.vendorId, vendorIds), eq(vendorPayments.orgId, orgId))),
        ])
      : [[], []];

  const quoteByVendor = new Map(quoteRows.map((q) => [q.vendorId, q.quoteAmount]));
  const paymentsByVendor = new Map<string, Array<{ id: string; amount: string; status: string }>>();
  for (const p of paymentRows) {
    const list = paymentsByVendor.get(p.vendorId) ?? [];
    list.push({ id: p.id, amount: p.amount, status: p.status });
    paymentsByVendor.set(p.vendorId, list);
  }

  // Transform into VendorTableRow[], computing aggregates server-side
  let rows: VendorTableRow[] = vendorBaseRows.map((v) => {
    const payments = paymentsByVendor.get(v.id) ?? [];
    const activePayments = payments.filter((p) => p.status !== "cancelled");
    const totalPaid = activePayments.filter((p) => p.status === "paid").reduce((sum, p) => sum + Number(p.amount), 0);
    const totalAll = activePayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDue = activePayments
      .filter((p) => p.status === "pending" || p.status === "overdue")
      .reduce((sum, p) => sum + Number(p.amount), 0);
    const hasOverdue = activePayments.some((p) => p.status === "overdue");

    const rawQuote = quoteByVendor.get(v.id);
    const quoteAmount = rawQuote != null ? Number(rawQuote) : null;

    const base = quoteAmount ?? totalAll;
    const percentPaid = base > 0 ? Math.round((totalPaid / base) * 100) : 0;

    return {
      id: v.id,
      name: v.name,
      vendor_type: v.vendorType,
      service_type: v.serviceType,
      quote_amount: quoteAmount,
      total_paid: totalPaid,
      total_due: totalDue,
      percent_paid: percentPaid,
      has_overdue: hasOverdue,
      payment_count: activePayments.length,
    };
  });

  // Apply type filter in app code
  if (typeFilter !== "all") {
    rows = rows.filter((r) => r.vendor_type === typeFilter);
  }

  // Compute stats from filtered rows
  const stats = {
    totalVendors: rows.length,
    totalQuoted: rows.reduce((sum, r) => sum + (r.quote_amount ?? 0), 0),
    totalPaid: rows.reduce((sum, r) => sum + r.total_paid, 0),
    totalDue: rows.reduce((sum, r) => sum + r.total_due, 0),
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Vendors</h1>
        <p className="text-base-content/60">Manage vendor contracts and payments for {currentYear}</p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{stats.totalVendors}</div>
            <div className="text-base-content/60 text-sm">Vendors</div>
          </div>
        </div>
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">${stats.totalQuoted.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Quoted</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">${stats.totalPaid.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Paid</div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">${stats.totalDue.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Balance Due</div>
          </div>
        </div>
      </div>

      {/* Filters + Add Vendor */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Suspense>
          <VendorFilters years={years} currentYear={currentYear} currentType={typeFilter} />
        </Suspense>
        <VendorForm
          serviceTypes={SERVICE_TYPES}
          serviceTypeLabels={serviceTypeLabels}
          year={currentYear}
          createAction={createVendorFormAction}
        />
      </div>

      {/* Table */}
      <SectionCard noPadding>
        {rows.length > 0 ? (
          <VendorsTable vendors={rows} />
        ) : (
          <div className="py-8 text-center text-base-content/60">No vendors found. Add a vendor to get started.</div>
        )}
      </SectionCard>
    </div>
  );
}
