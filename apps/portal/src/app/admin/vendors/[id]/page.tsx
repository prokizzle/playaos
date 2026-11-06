import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, StatCard } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { ArrowLeft, CircleDollarSign, FileText, ReceiptText, Wallet } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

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
  return updatePayment(formData);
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
  await requireEventFeature("VendorManagement", "admin");
  const currentYear = new Date().getFullYear();

  // Fetch vendor base info using dbAdmin.select to avoid TypeScript recursion
  const vendorRows = await dbAdmin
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
    dbAdmin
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
      .where(
        and(
          eq(vendorQuotes.vendorId, id),
          eq(vendorQuotes.year, vendor.year ?? currentYear),
          eq(vendorQuotes.orgId, orgId),
        ),
      ),
    dbAdmin
      .select({
        id: vendorPayments.id,
        amount: vendorPayments.amount,
        description: vendorPayments.description,
        dueDate: vendorPayments.dueDate,
        paidDate: vendorPayments.paidDate,
        status: vendorPayments.status,
      })
      .from(vendorPayments)
      .where(and(eq(vendorPayments.vendorId, id), eq(vendorPayments.orgId, orgId))),
  ]);

  const quoteRaw = quoteRows[0] ?? null;
  const quote = quoteRaw
    ? {
        id: quoteRaw.id,
        quote_amount: quoteRaw.quoteAmount != null ? Number(quoteRaw.quoteAmount) : null,
        prior_year_amount: quoteRaw.priorYearAmount != null ? Number(quoteRaw.priorYearAmount) : null,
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
  const activePayments = payments.filter((p) => p.status !== "cancelled");
  const totalPaid = activePayments.filter((p) => p.status === "paid").reduce((sum, p) => sum + p.amount, 0);
  const totalDue = activePayments
    .filter((p) => p.status === "pending" || p.status === "overdue")
    .reduce((sum, p) => sum + p.amount, 0);

  return (
    <div className="space-y-6">
      <Button asChild variant="ghost" size="sm" className="gap-2">
        <Link href="/admin/vendors">
          <ArrowLeft className="h-4 w-4" />
          Back to Vendors
        </Link>
      </Button>

      {/* Summary stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard icon={ReceiptText} label="Payments" value={String(payments.length)} sub="Recorded vendor payments" />
        <StatCard
          icon={CircleDollarSign}
          label="Paid"
          value={`$${totalPaid.toLocaleString()}`}
          sub="Completed payments"
          variant="success"
        />
        <StatCard
          icon={Wallet}
          label="Balance Due"
          value={`$${totalDue.toLocaleString()}`}
          sub="Remaining unpaid balance"
          variant={totalDue === 0 ? "success" : "warning"}
        />
        <StatCard
          icon={FileText}
          label="Quote"
          value={quote?.quote_amount != null ? `$${quote.quote_amount.toLocaleString()}` : "-"}
          sub="Current vendor quote"
          variant="info"
        />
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
