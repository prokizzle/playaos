"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import type { ServiceType } from "./types";

export async function createVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const year = new Date().getFullYear();

      const result = await supabase.from("vendors").insert({
        name: formData.get("name") as string,
        contact_name: (formData.get("contactName") as string) || null,
        contact_email: (formData.get("contactEmail") as string) || null,
        contact_phone: (formData.get("contactPhone") as string) || null,
        service_type: formData.get("serviceType") as ServiceType,
        contract_url: (formData.get("contractUrl") as string) || null,
        notes: (formData.get("notes") as string) || null,
        vendor_type: (formData.get("vendorType") as string) || "contractor",
        website: (formData.get("website") as string) || null,
        on_playa_address: (formData.get("onPlayaAddress") as string) || null,
        year,
      });

      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "createVendor" },
  );
}

export async function updateVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const vendorId = formData.get("vendorId") as string;

      const result = await supabase
        .from("vendors")
        .update({
          name: formData.get("name") as string,
          contact_name: (formData.get("contactName") as string) || null,
          contact_email: (formData.get("contactEmail") as string) || null,
          contact_phone: (formData.get("contactPhone") as string) || null,
          service_type: formData.get("serviceType") as ServiceType,
          contract_url: (formData.get("contractUrl") as string) || null,
          notes: (formData.get("notes") as string) || null,
          vendor_type: (formData.get("vendorType") as string) || "contractor",
          website: (formData.get("website") as string) || null,
          on_playa_address: (formData.get("onPlayaAddress") as string) || null,
        })
        .eq("id", vendorId);

      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "updateVendor" },
  );
}

export async function deleteVendor(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const vendorId = formData.get("vendorId") as string;

      const result = await supabase.from("vendors").delete().eq("id", vendorId);
      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "deleteVendor" },
  );
}

export async function createPayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();

      const result = await supabase.from("vendor_payments").insert({
        vendor_id: formData.get("vendorId") as string,
        amount: Number.parseFloat(formData.get("amount") as string),
        description: (formData.get("description") as string) || null,
        due_date: (formData.get("dueDate") as string) || null,
        status: "pending",
      });

      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "createPayment" },
  );
}

export async function updatePayment(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const paymentId = formData.get("paymentId") as string;

      const result = await supabase
        .from("vendor_payments")
        .update({
          amount: Number.parseFloat(formData.get("amount") as string),
          description: (formData.get("description") as string) || null,
          due_date: (formData.get("dueDate") as string) || null,
        })
        .eq("id", paymentId);

      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "updatePayment" },
  );
}

export async function updatePaymentStatus(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();
      const paymentId = formData.get("paymentId") as string;
      const status = formData.get("status") as string;

      const updateData: Record<string, string | null> = { status };
      if (status === "paid") {
        updateData.paid_date = new Date().toISOString().split("T")[0];
      }

      const result = await supabase.from("vendor_payments").update(updateData).eq("id", paymentId);
      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "updatePaymentStatus" },
  );
}

export async function upsertVendorQuote(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createServiceClient();

      const vendorId = formData.get("vendorId") as string;
      const year = Number.parseInt(formData.get("year") as string, 10);
      const quoteAmount = formData.get("quoteAmount") as string;
      const priorYearAmount = formData.get("priorYearAmount") as string;
      const deadline = formData.get("deadline") as string;
      const estimateReceived = formData.get("estimateReceived") === "on";
      const emailSentAt = formData.get("emailSentAt") as string;
      const notes = formData.get("notes") as string;

      const result = await supabase.from("vendor_quotes").upsert(
        {
          vendor_id: vendorId,
          year,
          quote_amount: quoteAmount ? Number.parseFloat(quoteAmount) : null,
          prior_year_amount: priorYearAmount ? Number.parseFloat(priorYearAmount) : null,
          deadline: deadline || null,
          estimate_received: estimateReceived,
          email_sent_at: emailSentAt || null,
          notes: notes || null,
        },
        { onConflict: "vendor_id,year" },
      );

      unwrapMutation(result);
      invalidate.adminVendors();
    },
    { action: "upsertVendorQuote" },
  );
}
