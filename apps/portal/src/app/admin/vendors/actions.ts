"use server";

import { db } from "@playa-os/db/client";
import { vendorPayments, vendorQuotes, vendors } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import type { ServiceType } from "./types";

const PAYMENT_STATUSES = ["pending", "paid", "overdue", "cancelled"] as const;

async function requireVendorInOrg(vendorId: string, orgId: string) {
  const vendor = await db.query.vendors.findFirst({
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
  return amount.toString();
}

function parseOptionalAmount(value: string) {
  if (!value) return null;
  const amount = Number.parseFloat(value);
  return Number.isFinite(amount) ? amount.toString() : null;
}

function parsePaymentStatus(value: FormDataEntryValue | null) {
  if (typeof value !== "string" || !(PAYMENT_STATUSES as readonly string[]).includes(value)) {
    throw new ValidationError("Invalid payment status");
  }
  return value;
}

export async function createVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      const parsedYear = Number.parseInt(formData.get("year") as string, 10);
      const year = Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear();

      await db.insert(vendors).values({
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
      const { orgId } = await requireAdminContext();
      const vendorId = formData.get("vendorId") as string;

      const updatedRows = await db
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
      const { orgId } = await requireAdminContext();
      const vendorId = formData.get("vendorId") as string;

      const deletedRows = await db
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
      const { orgId } = await requireAdminContext();
      const vendorId = formData.get("vendorId") as string;
      await requireVendorInOrg(vendorId, orgId);

      await db.insert(vendorPayments).values({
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
      const { orgId } = await requireAdminContext();
      const paymentId = formData.get("paymentId") as string;

      const updatedRows = await db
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
      const { orgId } = await requireAdminContext();
      const paymentId = formData.get("paymentId") as string;
      const status = parsePaymentStatus(formData.get("status"));

      const setData: Record<string, unknown> = { status };
      if (status === "paid") {
        setData.paidDate = new Date().toISOString().split("T")[0];
      } else {
        setData.paidDate = null;
      }

      const updatedRows = await db
        .update(vendorPayments)
        .set(setData)
        .where(and(eq(vendorPayments.id, paymentId), eq(vendorPayments.orgId, orgId)))
        .returning({ id: vendorPayments.id });

      if (updatedRows.length === 0) {
        throw new NotFoundError("Payment", paymentId);
      }

      invalidate.adminVendors();
    },
    { action: "updatePaymentStatus" },
  );
}

export async function upsertVendorQuote(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const vendorId = formData.get("vendorId") as string;
      const year = Number.parseInt(formData.get("year") as string, 10);
      const quoteAmount = formData.get("quoteAmount") as string;
      const priorYearAmount = formData.get("priorYearAmount") as string;
      const deadline = formData.get("deadline") as string;
      const estimateReceived = formData.get("estimateReceived") === "on";
      const emailSentAt = formData.get("emailSentAt") as string;
      const notes = formData.get("notes") as string;
      await requireVendorInOrg(vendorId, orgId);

      await db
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
          target: [vendorQuotes.vendorId, vendorQuotes.year],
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
