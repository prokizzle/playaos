import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { ArrowLeft } from "lucide-react";

import { hasAdminRole } from "@/lib/auth/roles";
import { createServiceClient } from "@/lib/supabase/server";

import {
  createPayment,
  deleteVendor,
  updatePayment,
  updatePaymentStatus,
  updateVendor,
  upsertVendorQuote,
} from "../actions";
import { PaymentForm } from "../payment-form";
import { PaymentRow } from "../payment-row";
import { paymentStatusColors, SERVICE_TYPES, serviceTypeLabels } from "../types";
import { VendorCard } from "../vendor-card";
import { QuoteEditor } from "./quote-editor";

async function updateVendorAction(formData: FormData) {
  "use server";
  await updateVendor(formData);
}

async function deleteVendorAction(formData: FormData) {
  "use server";
  await deleteVendor(formData);
}

async function createPaymentAction(formData: FormData) {
  "use server";
  await createPayment(formData);
}

async function updatePaymentAction(formData: FormData) {
  "use server";
  await updatePayment(formData);
}

async function updatePaymentStatusAction(formData: FormData) {
  "use server";
  await updatePaymentStatus(formData);
}

async function upsertQuoteAction(formData: FormData) {
  "use server";
  await upsertVendorQuote(formData);
}

export default async function VendorDetailPage(props: { params: Promise<{ id: string }> }) {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { id } = await props.params;
  const supabase = await createServiceClient();
  const currentYear = new Date().getFullYear();

  const { data: vendor, error } = await supabase
    .from("vendors")
    .select(`
      id,
      name,
      contact_name,
      contact_email,
      contact_phone,
      service_type,
      contract_url,
      notes,
      year,
      vendor_type,
      website,
      on_playa_address,
      vendor_quotes(*),
      vendor_payments(
        id,
        amount,
        description,
        due_date,
        paid_date,
        status
      )
    `)
    .eq("id", id)
    .single();

  if (error || !vendor) {
    notFound();
  }

  // Find quote for the vendor's year
  const quotes = vendor.vendor_quotes as
    | {
        id: string;
        quote_amount: number | null;
        prior_year_amount: number | null;
        deadline: string | null;
        estimate_received: boolean;
        email_sent_at: string | null;
        notes: string | null;
      }[]
    | null;
  const quote = quotes?.[0] ?? null;

  // Calculate payment stats
  const payments = vendor.vendor_payments ?? [];
  const totalPaid = payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + Number(p.amount), 0);
  const totalAll = payments.reduce((sum, p) => sum + Number(p.amount), 0);
  const totalDue = totalAll - totalPaid;

  return (
    <div className="space-y-6">
      <Link href="/admin/vendors" className="btn btn-ghost btn-sm gap-2">
        <ArrowLeft className="h-4 w-4" />
        Back to Vendors
      </Link>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card border bg-base-100">
          <div className="card-body p-4">
            <div className="font-bold text-2xl">{payments.length}</div>
            <div className="text-base-content/60 text-sm">Payments</div>
          </div>
        </div>
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-success">${totalPaid.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Paid</div>
          </div>
        </div>
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-warning">${totalDue.toLocaleString()}</div>
            <div className="text-base-content/60 text-sm">Balance Due</div>
          </div>
        </div>
        <div className="card border border-info/30 bg-info/10">
          <div className="card-body p-4">
            <div className="font-bold text-2xl text-info">
              {quote?.quote_amount != null ? `$${quote.quote_amount.toLocaleString()}` : "-"}
            </div>
            <div className="text-base-content/60 text-sm">Quote</div>
          </div>
        </div>
      </div>

      {/* Quote Editor */}
      <QuoteEditor
        vendorId={vendor.id}
        year={vendor.year ?? currentYear}
        quote={quote}
        upsertAction={upsertQuoteAction}
      />

      {/* Vendor Card with payments */}
      <VendorCard
        vendor={{
          id: vendor.id,
          name: vendor.name,
          contact_name: vendor.contact_name,
          contact_email: vendor.contact_email,
          contact_phone: vendor.contact_phone,
          service_type: vendor.service_type,
          contract_url: vendor.contract_url,
          notes: vendor.notes,
          vendor_type: vendor.vendor_type,
          website: vendor.website,
          on_playa_address: vendor.on_playa_address,
        }}
        serviceTypes={SERVICE_TYPES}
        serviceTypeLabels={serviceTypeLabels}
        updateAction={updateVendorAction}
        deleteAction={deleteVendorAction}
      >
        {/* Payments Table */}
        <div className="overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Amount</th>
                <th>Due Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-4 text-center text-base-content/60">
                    No payments recorded
                  </td>
                </tr>
              ) : (
                payments.map((payment) => (
                  <PaymentRow
                    key={payment.id}
                    payment={payment}
                    statusColors={paymentStatusColors}
                    updateAction={updatePaymentAction}
                    markPaidAction={updatePaymentStatusAction}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Add Payment Form */}
        <div className="border-base-300 border-t p-4">
          <PaymentForm vendorId={vendor.id} createAction={createPaymentAction} />
        </div>
      </VendorCard>
    </div>
  );
}
