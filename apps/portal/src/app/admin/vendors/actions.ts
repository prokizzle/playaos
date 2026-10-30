"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles, vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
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
import { and, eq, isNull } from "drizzle-orm";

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

async function requireVendorInOrg(vendorId: string, orgId: string) {
  const vendor = await dbAdmin.query.vendors.findFirst({
    where: and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId)),
    columns: { id: true },
  });
  if (!vendor) throw new NotFoundError("Vendor");
  return vendor;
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
      const { orgId } = await requireFinanceAdminContext();
      const parsedYear = Number.parseInt(formData.get("year") as string, 10);
      const year = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();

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
      const { orgId } = await requireFinanceAdminContext();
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
        .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId)))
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
      const { orgId } = await requireFinanceAdminContext();
      const vendorId = formData.get("vendorId") as string;

      const deletedRows = await dbAdmin
        .delete(vendors)
        .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId)))
        .returning({ id: vendors.id });

      if (deletedRows.length === 0) {
        throw new NotFoundError("Vendor", vendorId);
      }

      invalidate.adminVendors();
    },
    { action: "deleteVendor" },
  );
}

export async function createPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireFinanceAdminContext();
      const vendorId = formData.get("vendorId") as string;
      await requireVendorInOrg(vendorId, orgId);

      await dbAdmin.insert(vendorPayments).values({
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
      const { orgId } = await requireFinanceAdminContext();
      const paymentId = formData.get("paymentId") as string;

      const updatedRows = await dbAdmin
        .update(vendorPayments)
        .set({
          amount: parseRequiredAmount(formData.get("amount")),
          description: (formData.get("description") as string) || null,
          dueDate: (formData.get("dueDate") as string) || null,
        })
        .where(and(eq(vendorPayments.id, paymentId), eq(vendorPayments.orgId, orgId)))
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
      const { orgId } = await requireFinanceAdminContext();
      const paymentId = formData.get("paymentId") as string;
      const status = parsePaymentStatus(formData.get("status"));

      // Load the current status and enforce the state machine — terminal
      // payments (paid/cancelled) can't be reopened, and only valid transitions
      // are allowed. Without this, any payment could be flipped to any status.
      const current = await dbAdmin.query.vendorPayments.findFirst({
        where: and(eq(vendorPayments.id, paymentId), eq(vendorPayments.orgId, orgId)),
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
        .where(
          and(
            eq(vendorPayments.id, paymentId),
            eq(vendorPayments.orgId, orgId),
            eq(vendorPayments.status, current.status),
          ),
        )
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
      const { orgId } = await requireFinanceAdminContext();

      const vendorId = formData.get("vendorId") as string;
      const year = Number.parseInt(formData.get("year") as string, 10);
      const quoteAmount = formData.get("quoteAmount") as string;
      const priorYearAmount = formData.get("priorYearAmount") as string;
      const deadline = formData.get("deadline") as string;
      const estimateReceived = formData.get("estimateReceived") === "on";
      const emailSentAt = formData.get("emailSentAt") as string;
      const notes = formData.get("notes") as string;
      await requireVendorInOrg(vendorId, orgId);

      await dbAdmin
        .insert(vendorQuotes)
        .values({
          vendorId,
          year,
          quoteAmount: parseOptionalAmount(quoteAmount),
          priorYearAmount: parseOptionalAmount(priorYearAmount),
          deadline: deadline || null,
          estimateReceived,
          emailSentAt: emailSentAt || null,
          notes: notes || null,
          orgId,
        })
        .onConflictDoUpdate({
          target: [vendorQuotes.orgId, vendorQuotes.vendorId, vendorQuotes.year],
          targetWhere: isNull(vendorQuotes.eventId),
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
