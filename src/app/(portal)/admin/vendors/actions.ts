"use server";

import { and, eq } from "drizzle-orm";

import { requireOrgContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { vendorPayments, vendorQuotes, vendors } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

import type { ServiceType } from "./types";

export async function createVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const year = new Date().getFullYear();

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
      const { orgId } = await requireOrgContext();
      const vendorId = formData.get("vendorId") as string;

      await db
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
        .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId)));

      invalidate.adminVendors();
    },
    { action: "updateVendor" },
  );
}

export async function deleteVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const vendorId = formData.get("vendorId") as string;

      await db
        .delete(vendors)
        .where(and(eq(vendors.id, vendorId), eq(vendors.orgId, orgId)));

      invalidate.adminVendors();
    },
    { action: "deleteVendor" },
  );
}

export async function createPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      await db.insert(vendorPayments).values({
        vendorId: formData.get("vendorId") as string,
        amount: (Number.parseFloat(formData.get("amount") as string)).toString(),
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
      const { orgId } = await requireOrgContext();
      const paymentId = formData.get("paymentId") as string;

      await db
        .update(vendorPayments)
        .set({
          amount: (Number.parseFloat(formData.get("amount") as string)).toString(),
          description: (formData.get("description") as string) || null,
          dueDate: (formData.get("dueDate") as string) || null,
        })
        .where(and(eq(vendorPayments.id, paymentId), eq(vendorPayments.orgId, orgId)));

      invalidate.adminVendors();
    },
    { action: "updatePayment" },
  );
}

export async function updatePaymentStatus(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();
      const paymentId = formData.get("paymentId") as string;
      const status = formData.get("status") as string;

      const setData: Record<string, unknown> = { status };
      if (status === "paid") {
        setData.paidDate = new Date().toISOString().split("T")[0];
      }

      await db
        .update(vendorPayments)
        .set(setData)
        .where(and(eq(vendorPayments.id, paymentId), eq(vendorPayments.orgId, orgId)));

      invalidate.adminVendors();
    },
    { action: "updatePaymentStatus" },
  );
}

export async function upsertVendorQuote(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOrgContext();

      const vendorId = formData.get("vendorId") as string;
      const year = Number.parseInt(formData.get("year") as string, 10);
      const quoteAmount = formData.get("quoteAmount") as string;
      const priorYearAmount = formData.get("priorYearAmount") as string;
      const deadline = formData.get("deadline") as string;
      const estimateReceived = formData.get("estimateReceived") === "on";
      const emailSentAt = formData.get("emailSentAt") as string;
      const notes = formData.get("notes") as string;

      await db
        .insert(vendorQuotes)
        .values({
          vendorId,
          year,
          quoteAmount: quoteAmount ? Number.parseFloat(quoteAmount).toString() : null,
          priorYearAmount: priorYearAmount ? Number.parseFloat(priorYearAmount).toString() : null,
          deadline: deadline || null,
          estimateReceived,
          emailSentAt: emailSentAt || null,
          notes: notes || null,
          orgId,
        })
        .onConflictDoUpdate({
          target: [vendorQuotes.vendorId, vendorQuotes.year],
          set: {
            quoteAmount: quoteAmount ? Number.parseFloat(quoteAmount).toString() : null,
            priorYearAmount: priorYearAmount ? Number.parseFloat(priorYearAmount).toString() : null,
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
