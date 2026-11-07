"use server";

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { budgetItems, profiles, vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  assertValidVendorPaymentAmount,
  assertValidVendorPaymentTransition,
  VENDOR_PAYMENT_STATUSES,
  type VendorPaymentStatus,
} from "@playa-os/portal-data/contracts";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq, inArray, isNotNull, isNull, ne, or, type SQL } from "drizzle-orm";

import { financeScopeActor } from "@/lib/finance-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import type { ServiceType } from "./types";

const KNOWN_ADMIN_ROLES = new Set(["finance", "operations", "membership", "scholarship"]);

/**
 * Vendor data is financial — gate every mutation on the finance sub-role.
 * super_admins and developers always pass; plain admins (no sub-roles) pass;
 * sub-role admins must explicitly hold "finance". Mirrors the bookkeeping/budget
 * finance guard.
 */
async function requireFinanceAdminContext() {
  const ctx = await requireAdminContext();
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, ctx.profileId), eq(profiles.orgId, ctx.orgId)),
    columns: { role: true, adminRoles: true, isDeveloper: true },
  });
  if (profile?.role === "super_admin" || profile?.isDeveloper === true) return ctx;

  const adminRoles = ((profile?.adminRoles as string[] | null) ?? [])
    .map((role) => role.trim())
    .filter((role) => KNOWN_ADMIN_ROLES.has(role));
  const hasFinance = adminRoles.length === 0 ? profile?.role === "admin" : adminRoles.includes("finance");

  if (!hasFinance) throw new ForbiddenError("Finance role required");
  return ctx;
}

/**
 * Re-authorize the scope the form was rendered for (ADR-132). The token comes from the form, never
 * the event cookie (another tab may have switched events) and never the clock.
 */
async function requireRenderedScope(ctx: EventAccessActor, formData: FormData) {
  // requireFinanceAdminContext already verified finance: delegates scope as organizers here.
  return resolveRenderedEventScope(
    financeScopeActor({ orgId: ctx.orgId, profileId: ctx.profileId, role: ctx.role }, true),
    formData.get("scope"),
    "manage",
  );
}

/** The vendor roster is year-scoped (vendors has no event_id): the rendered scope's year. */
function vendorInRoster(orgId: string, scope: RenderableEventScope): SQL {
  return and(eq(vendors.orgId, orgId), eq(vendors.year, scope.year)) as SQL;
}

async function requireVendorInRoster(vendorId: string, orgId: string, scope: RenderableEventScope) {
  const vendor = await dbAdmin.query.vendors.findFirst({
    where: and(eq(vendors.id, vendorId), vendorInRoster(orgId, scope)),
    columns: { id: true },
  });
  if (!vendor) throw new NotFoundError("Vendor", vendorId);
  return vendor;
}

/** The event a scoped write attributes to: the rendered event, or null on the annual path. */
function scopeEventId(scope: RenderableEventScope): string | null {
  return scope.kind === "event" ? scope.event.id : null;
}

/**
 * Payments the rendered scope may touch: this org, the scope's event (or no event on the annual
 * path), and a vendor on the scope's year roster. An A-rendered form never reaches B's or annual rows.
 */
function paymentInScope(paymentId: string, orgId: string, scope: RenderableEventScope): SQL {
  const eventId = scopeEventId(scope);
  const roster = dbAdmin.select({ id: vendors.id }).from(vendors).where(vendorInRoster(orgId, scope));
  return and(
    eq(vendorPayments.id, paymentId),
    eq(vendorPayments.orgId, orgId),
    eventId === null ? isNull(vendorPayments.eventId) : eq(vendorPayments.eventId, eventId),
    inArray(vendorPayments.vendorId, roster),
  ) as SQL;
}

type EventScopedTable = typeof vendorPayments | typeof vendorQuotes | typeof budgetItems;

/**
 * Rows of a vendor that the rendered scope does NOT own. Event path: another event's rows or any
 * event-less row. Annual path: event rows, plus, for tables that carry their own year (quotes,
 * budget items), event-less rows of another year or of no year — the vendor's roster year does
 * not constrain theirs, and deleting the vendor would cascade or unlink them too.
 */
function vendorRowsOutsideScope(table: EventScopedTable, vendorId: string, orgId: string, scope: RenderableEventScope) {
  const eventId = scopeEventId(scope);
  let outside: SQL | undefined;
  if (eventId !== null) outside = or(isNull(table.eventId), ne(table.eventId, eventId));
  else if ("year" in table) outside = or(isNotNull(table.eventId), isNull(table.year), ne(table.year, scope.year));
  else outside = isNotNull(table.eventId);
  return and(eq(table.orgId, orgId), eq(table.vendorId, vendorId), outside) as SQL;
}

/**
 * vendors has no event_id, so one vendor row is shared by every same-year event and the annual path.
 * Deleting it cascades to vendor_payments/vendor_quotes and nulls budget_items.vendor_id everywhere,
 * so refuse when any of those rows belong outside the rendered scope. Runs inside the caller's
 * transaction after the vendor row is locked, so no out-of-scope row can appear before the delete.
 */
async function assertVendorOnlyUsedInScope(tx: Tx, vendorId: string, orgId: string, scope: RenderableEventScope) {
  const [payment, quote, budgetItem] = await Promise.all(
    [vendorPayments, vendorQuotes, budgetItems].map((table) =>
      tx
        .select({ id: table.id })
        .from(table)
        .where(vendorRowsOutsideScope(table, vendorId, orgId, scope))
        .limit(1),
    ),
  );
  if (payment.length > 0 || quote.length > 0 || budgetItem.length > 0) {
    throw new ConflictError(
      "This vendor has quotes, payments, or budget items in another event or year plan. Remove those first.",
    );
  }
}

function parseRequiredAmount(value: FormDataEntryValue | null) {
  const amount = Number.parseFloat(String(value ?? ""));
  if (!Number.isFinite(amount)) {
    throw new ValidationError("Amount is required");
  }
  // Round to cents BEFORE validating: the column is numeric(10,2), so a sub-cent
  // input like 0.001 would otherwise pass the > 0 check and then silently round
  // to 0.00 on insert, reintroducing the zero-amount corruption.
  const normalized = Math.round(amount * 100) / 100;
  assertValidVendorPaymentAmount(normalized);
  return normalized.toFixed(2);
}

function parseOptionalAmount(value: string) {
  if (!value) return null;
  const amount = Number.parseFloat(value);
  return Number.isFinite(amount) ? amount.toString() : null;
}

function parsePaymentStatus(value: FormDataEntryValue | null): VendorPaymentStatus {
  if (typeof value !== "string" || !(VENDOR_PAYMENT_STATUSES as readonly string[]).includes(value)) {
    throw new ValidationError("Invalid payment status");
  }
  return value as VendorPaymentStatus;
}

export async function createVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      // Always the rendered scope's year: never the column's DB-clock default or a client year.
      const { year } = await requireRenderedScope(ctx, formData);

      await dbAdmin.insert(vendors).values({
        name: formData.get("name") as string,
        contactName: (formData.get("contactName") as string) || null,
        contactEmail: (formData.get("contactEmail") as string) || null,
        contactPhone: (formData.get("contactPhone") as string) || null,
        serviceType: formData.get("serviceType") as ServiceType,
        contractUrl: (formData.get("contractUrl") as string) || null,
        notes: (formData.get("notes") as string) || null,
        vendorType: (formData.get("vendorType") as string) || "contractor",
        website: (formData.get("website") as string) || null,
        onPlayaAddress: (formData.get("onPlayaAddress") as string) || null,
        year,
        orgId,
      });

      invalidate.adminVendors();
    },
    { action: "createVendor" },
  );
}

export async function updateVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      const scope = await requireRenderedScope(ctx, formData);
      const vendorId = formData.get("vendorId") as string;

      const updatedRows = await dbAdmin
        .update(vendors)
        .set({
          name: formData.get("name") as string,
          contactName: (formData.get("contactName") as string) || null,
          contactEmail: (formData.get("contactEmail") as string) || null,
          contactPhone: (formData.get("contactPhone") as string) || null,
          serviceType: formData.get("serviceType") as ServiceType,
          contractUrl: (formData.get("contractUrl") as string) || null,
          notes: (formData.get("notes") as string) || null,
          vendorType: (formData.get("vendorType") as string) || "contractor",
          website: (formData.get("website") as string) || null,
          onPlayaAddress: (formData.get("onPlayaAddress") as string) || null,
        })
        .where(and(eq(vendors.id, vendorId), vendorInRoster(orgId, scope)))
        .returning({ id: vendors.id });

      if (updatedRows.length === 0) {
        throw new NotFoundError("Vendor", vendorId);
      }

      invalidate.adminVendors();
    },
    { action: "updateVendor" },
  );
}

export async function deleteVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      const scope = await requireRenderedScope(ctx, formData);
      const vendorId = formData.get("vendorId") as string;
      await dbAdmin.transaction(async (tx) => {
        // Lock the vendor first: FK inserts of quotes/payments take KEY SHARE on it, so they wait
        // until this transaction ends and cannot slip in between the check and the delete.
        const [vendor] = await tx
          .select({ id: vendors.id })
          .from(vendors)
          .where(and(eq(vendors.id, vendorId), vendorInRoster(orgId, scope)))
          .for("update");
        if (!vendor) throw new NotFoundError("Vendor", vendorId);

        await assertVendorOnlyUsedInScope(tx, vendorId, orgId, scope);

        await tx.delete(vendors).where(and(eq(vendors.id, vendorId), vendorInRoster(orgId, scope)));
      });

      invalidate.adminVendors();
    },
    { action: "deleteVendor" },
  );
}

export async function createPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      // Read access: vendor payments are reconciliation, which an archived event still allows
      // (ADR-132; allowlisted per action in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        financeScopeActor({ orgId: ctx.orgId, profileId: ctx.profileId, role: ctx.role }, true),
        formData.get("scope"),
        "manage",
        { access: "read" },
      );
      const vendorId = formData.get("vendorId") as string;
      await requireVendorInRoster(vendorId, orgId, scope);

      await dbAdmin.insert(vendorPayments).values({
        eventId: scopeEventId(scope),
        vendorId,
        amount: parseRequiredAmount(formData.get("amount")),
        description: (formData.get("description") as string) || null,
        dueDate: (formData.get("dueDate") as string) || null,
        status: "pending",
        orgId,
      });

      invalidate.adminVendors();
    },
    { action: "createPayment" },
  );
}

export async function updatePayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      // Read access: vendor payments are reconciliation, which an archived event still allows
      // (ADR-132; allowlisted per action in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        financeScopeActor({ orgId: ctx.orgId, profileId: ctx.profileId, role: ctx.role }, true),
        formData.get("scope"),
        "manage",
        { access: "read" },
      );
      const paymentId = formData.get("paymentId") as string;

      const updatedRows = await dbAdmin
        .update(vendorPayments)
        .set({
          amount: parseRequiredAmount(formData.get("amount")),
          description: (formData.get("description") as string) || null,
          dueDate: (formData.get("dueDate") as string) || null,
        })
        .where(paymentInScope(paymentId, orgId, scope))
        .returning({ id: vendorPayments.id });

      if (updatedRows.length === 0) {
        throw new NotFoundError("Payment", paymentId);
      }

      invalidate.adminVendors();
    },
    { action: "updatePayment" },
  );
}

export async function updatePaymentStatus(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      // Read access: vendor payments are reconciliation, which an archived event still allows
      // (ADR-132; allowlisted per action in event-scope-delegated-actor.test.ts).
      const scope = await resolveRenderedEventScope(
        financeScopeActor({ orgId: ctx.orgId, profileId: ctx.profileId, role: ctx.role }, true),
        formData.get("scope"),
        "manage",
        { access: "read" },
      );
      const paymentId = formData.get("paymentId") as string;
      const status = parsePaymentStatus(formData.get("status"));

      // Load the current status and enforce the state machine — terminal
      // payments (paid/cancelled) can't be reopened, and only valid transitions
      // are allowed. Without this, any payment could be flipped to any status.
      const current = await dbAdmin.query.vendorPayments.findFirst({
        where: paymentInScope(paymentId, orgId, scope),
        columns: { status: true },
      });
      if (!current) throw new NotFoundError("Payment", paymentId);
      assertValidVendorPaymentTransition(current.status as VendorPaymentStatus, status);

      const setData: Record<string, unknown> = { status };
      if (status === "paid") {
        setData.paidDate = new Date().toISOString().split("T")[0];
      } else {
        setData.paidDate = null;
      }

      // Optimistic concurrency: only update if the status is still what we read.
      // If a concurrent request transitioned the payment between the read and the
      // write, the WHERE won't match → 0 rows → conflict, so a stale caller can't
      // reopen a now-terminal payment.
      const updatedRows = await dbAdmin
        .update(vendorPayments)
        .set(setData)
        .where(and(paymentInScope(paymentId, orgId, scope), eq(vendorPayments.status, current.status)))
        .returning({ id: vendorPayments.id });

      if (updatedRows.length === 0) {
        throw new ConflictError("Payment status changed concurrently. Please retry.");
      }

      invalidate.adminVendors();
    },
    { action: "updatePaymentStatus" },
  );
}

export async function upsertVendorQuote(formData: FormData) {
  return withErrorHandling(
    async () => {
      const ctx = await requireFinanceAdminContext();
      const { orgId } = ctx;
      const scope = await requireRenderedScope(ctx, formData);
      const eventId = scopeEventId(scope);

      const vendorId = formData.get("vendorId") as string;
      const quoteAmount = formData.get("quoteAmount") as string;
      const priorYearAmount = formData.get("priorYearAmount") as string;
      const deadline = formData.get("deadline") as string;
      const estimateReceived = formData.get("estimateReceived") === "on";
      const emailSentAt = formData.get("emailSentAt") as string;
      const notes = formData.get("notes") as string;
      await requireVendorInRoster(vendorId, orgId, scope);

      // Event path: one quote per (event, vendor), keyed by vendor_quotes_event_vendor_key; the
      // year is kept as provenance. Annual path: the legacy (vendor, year) key with no event.
      const conflict =
        eventId === null
          ? {
              target: [vendorQuotes.orgId, vendorQuotes.vendorId, vendorQuotes.year],
              targetWhere: isNull(vendorQuotes.eventId),
            }
          : {
              target: [vendorQuotes.orgId, vendorQuotes.eventId, vendorQuotes.vendorId],
              targetWhere: isNotNull(vendorQuotes.eventId),
            };

      await dbAdmin
        .insert(vendorQuotes)
        .values({
          eventId,
          vendorId,
          year: scope.year,
          quoteAmount: parseOptionalAmount(quoteAmount),
          priorYearAmount: parseOptionalAmount(priorYearAmount),
          deadline: deadline || null,
          estimateReceived,
          emailSentAt: emailSentAt || null,
          notes: notes || null,
          orgId,
        })
        .onConflictDoUpdate({
          ...conflict,
          set: {
            quoteAmount: parseOptionalAmount(quoteAmount),
            priorYearAmount: parseOptionalAmount(priorYearAmount),
            deadline: deadline || null,
            estimateReceived,
            emailSentAt: emailSentAt || null,
            notes: notes || null,
          },
        });

      invalidate.adminVendors();
    },
    { action: "upsertVendorQuote" },
  );
}
