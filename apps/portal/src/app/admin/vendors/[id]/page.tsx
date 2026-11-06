import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { Button, Card, StatCard } from "@playaos/ui-kit";
import { and, eq, isNull } from "drizzle-orm";
import { ArrowLeft, CircleDollarSign, FileText, ReceiptText, Wallet } from "lucide-react";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { financeScopeActor } from "@/lib/finance-event-scope";
import { eventScopeToken, getRequestEventScope, type RequestEventScope } from "@/lib/request-event-scope";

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
  return deleteVendor(formData);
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
  const { orgId, profileId, role } = await requireOrgContext();
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const actor = financeScopeActor({ orgId, profileId, role }, hasFinance);
  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = await getRequestEventScope(actor, "manage");
  await requireEventFeatureInScope("VendorManagement", orgId, scope.kind === "event" ? scope.event.id : null);

  return <VendorDetailContent actor={actor} vendorId={id} scope={scope} />;
}

function BackLink({ href }: { href: string }) {
  return (
    <Button asChild variant="ghost" size="sm" className="gap-2">
      <Link href={href}>
        <ArrowLeft className="h-4 w-4" />
        Back to Vendors
      </Link>
    </Button>
  );
}

/** A scope the page cannot render a form for: choose an event, set a year, or 404. */
function UnrenderableScope({
  scope,
  vendorId,
}: {
  scope: Exclude<RequestEventScope, { kind: "event" | "annual" }>;
  vendorId: string;
}) {
  if (scope.kind === "event_not_found") notFound();
  if (scope.kind === "event_required") {
    return (
      <div className="space-y-6">
        <BackLink href="/admin/vendors" />
        <EventRequiredNotice
          year={scope.year}
          candidates={scope.candidates}
          action={`/admin/vendors/${encodeURIComponent(vendorId)}`}
        />
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <BackLink href="/admin/vendors" />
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

export async function VendorDetailContent({
  actor,
  vendorId: id,
  scope,
}: {
  actor: EventAccessActor;
  vendorId: string;
  scope: RequestEventScope;
}) {
  if (scope.kind !== "event" && scope.kind !== "annual") return <UnrenderableScope scope={scope} vendorId={id} />;

  const { orgId } = actor;
  const currentYear = scope.year;
  const scopeToken = eventScopeToken(scope);
  const eventId = scope.kind === "event" ? scope.event.id : null;
  const listHref = eventId ? `/admin/vendors?eventId=${encodeURIComponent(eventId)}` : "/admin/vendors";

  // The vendor must be on the rendered scope's year roster (vendors has no event_id).
  const vendorRows = await dbAdmin
    .select()
    .from(vendors)
    .where(and(eq(vendors.id, id), eq(vendors.orgId, orgId), eq(vendors.year, currentYear)))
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
          eq(vendorQuotes.orgId, orgId),
          eventId === null
            ? and(eq(vendorQuotes.year, currentYear), isNull(vendorQuotes.eventId))
            : eq(vendorQuotes.eventId, eventId),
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
      .where(
        and(
          eq(vendorPayments.vendorId, id),
          eq(vendorPayments.orgId, orgId),
          eventId === null ? isNull(vendorPayments.eventId) : eq(vendorPayments.eventId, eventId),
        ),
      ),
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
      <BackLink href={listHref} />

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

      {/* Quote Editor. Keyed by scope: switching events remounts every editor, so a draft typed
          for one event can never be submitted with the next event's token. */}
      <QuoteEditor
        key={`quote-${scopeToken}`}
        vendorId={vendor.id}
        year={currentYear}
        scope={scopeToken}
        quote={quote}
        upsertAction={upsertQuoteAction}
      />

      {/* Vendor Card with payments */}
      <VendorCard
        key={`vendor-${scopeToken}`}
        scope={scopeToken}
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
                    key={`${scopeToken}-${payment.id}`}
                    payment={payment}
                    scope={scopeToken}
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
          <PaymentForm
            key={`payment-${scopeToken}`}
            vendorId={vendor.id}
            scope={scopeToken}
            createAction={createPaymentAction}
          />
        </div>
      </VendorCard>
    </div>
  );
}
