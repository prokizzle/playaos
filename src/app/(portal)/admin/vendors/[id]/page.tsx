import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { and, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { requireOrgContext } from "@/lib/auth/clerk";
import { hasAdminRole } from "@/lib/auth/roles";
import { db } from "@/lib/drizzle";
import { vendorPayments, vendorQuotes, vendors } from "@/lib/drizzle/schema/schema";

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
  const { orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Fetch vendor base info using db.select to avoid TypeScript recursion
  const vendorRows = await db
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), eq(vendors.orgId, orgId)))
    .limit(1);

  const vendor = vendorRows[0] ?? null;

  if (!vendor) {
    notFound();
  }

  // Fetch quotes and payments separately
  const [quoteRows, paymentRows] = await Promise.all([
    db
      .select({
        id: vendorQuotes.id,
        quoteAmount: vendorQuotes.quoteAmount,
        priorYearAmount: vendorQuotes.priorYearAmount,
        deadline: vendorQuotes.deadline,
        estimateReceived: vendorQuotes.estimateReceived,
        emailSentAt: vendorQuotes.emailSentAt,
        notes: vendorQuotes.notes,
      })
      .from(vendorQuotes)
      .where(and(eq(vendorQuotes.vendorId, id), eq(vendorQuotes.year, vendor.year ?? currentYear))),
    db
      .select({
        id: vendorPayments.id,
        amount: vendorPayments.amount,
        description: vendorPayments.description,
        dueDate: vendorPayments.dueDate,
        paidDate: vendorPayments.paidDate,
        status: vendorPayments.status,
      })
      .from(vendorPayments)
      .where(eq(vendorPayments.vendorId, id)),
  ]);

  const quoteRaw = quoteRows[0] ?? null;
  const quote = quoteRaw
    ? {
        id: quoteRaw.id,
        quote_amount: quoteRaw.quoteAmount ? Number(quoteRaw.quoteAmount) : null,
        prior_year_amount: quoteRaw.priorYearAmount ? Number(quoteRaw.priorYearAmount) : null,
        deadline: quoteRaw.deadline,
        estimate_received: quoteRaw.estimateReceived ?? false,
        email_sent_at: quoteRaw.emailSentAt,
        notes: quoteRaw.notes,
      }
    : null;

  // Calculate payment stats
  const payments = paymentRows.map((p) => ({
    id: p.id,
    amount: Number(p.amount),
    description: p.description,
    due_date: p.dueDate,
    paid_date: p.paidDate,
    status: p.status,
  }));
  const totalPaid = payments.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0);
  const totalAll = payments.reduce((sum, p) => sum + p.amount, 0);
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
          contact_name: vendor.contactName,
          contact_email: vendor.contactEmail,
          contact_phone: vendor.contactPhone,
          service_type: vendor.serviceType,
          contract_url: vendor.contractUrl,
          notes: vendor.notes,
          vendor_type: vendor.vendorType,
          website: vendor.website,
          on_playa_address: vendor.onPlayaAddress,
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
