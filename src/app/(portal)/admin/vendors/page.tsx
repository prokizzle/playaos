import { Suspense } from "react";

import { redirect } from "next/navigation";

import { hasAdminRole } from "@/lib/auth/roles";
import { createServiceClient } from "@/lib/supabase/server";

import { createVendor } from "./actions";
import type { VendorTableRow } from "./types";
import { SERVICE_TYPES, serviceTypeLabels } from "./types";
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
  const currentYear = params.year ? Number.parseInt(params.year, 10) : new Date().getFullYear();
  const typeFilter = params.type ?? "all";

  const supabase = await createServiceClient();

  // Fetch camp years for the filter dropdown
  const { data: campYears } = await supabase.from("camp_years").select("year").order("year", { ascending: false });

  const years = campYears?.map((cy) => cy.year) ?? [currentYear];
  // Ensure current year is in the list
  if (!years.includes(currentYear)) {
    years.unshift(currentYear);
  }

  // Fetch vendors with quotes and payments for the selected year
  const { data: vendors } = await supabase
    .from("vendors")
    .select(`
      id,
      name,
      vendor_type,
      service_type,
      vendor_quotes(quote_amount),
      vendor_payments(id, amount, status)
    `)
    .eq("year", currentYear)
    .order("name");

  // Transform into VendorTableRow[], computing aggregates server-side
  let rows: VendorTableRow[] = (vendors ?? []).map((v) => {
    const payments = v.vendor_payments ?? [];
    const totalPaid = payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + Number(p.amount), 0);
    const totalAll = payments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDue = totalAll - totalPaid;
    const hasOverdue = payments.some((p) => p.status === "overdue");

    // vendor_quotes is an array (left join); take first match for this year
    const quotes = v.vendor_quotes as { quote_amount: number | null }[] | null;
    const quoteAmount = quotes?.[0]?.quote_amount ?? null;

    const base = quoteAmount ?? totalAll;
    const percentPaid = base > 0 ? Math.round((totalPaid / base) * 100) : 0;

    return {
      id: v.id,
      name: v.name,
      vendor_type: v.vendor_type,
      service_type: v.service_type,
      quote_amount: quoteAmount,
      total_paid: totalPaid,
      total_due: totalDue,
      percent_paid: percentPaid,
      has_overdue: hasOverdue,
      payment_count: payments.length,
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
        <div className="card border bg-base-100">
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
          createAction={createVendorFormAction}
        />
      </div>

      {/* Table */}
      {rows.length > 0 ? (
        <VendorsTable vendors={rows} />
      ) : (
        <div className="py-8 text-center text-base-content/60">No vendors found. Add a vendor to get started.</div>
      )}
    </div>
  );
}
