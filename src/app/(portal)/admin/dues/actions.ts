"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { createServiceClient } from "@/lib/supabase/server";

/** Payment reminders are handled by a third-party service. No-op. */
export async function sendPaymentNudge(userId: string): Promise<Result<void>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();
      const { data, error } = await supabase
        .from("user_payment_status")
        .select("user_id")
        .eq("user_id", userId)
        .single();
      if (error || !data) throw new Error("Member not found");
      // Email sending handled by third-party service.
    },
    { action: "sendPaymentNudge" },
  );
}

/** Bulk payment reminders are handled by a third-party service. No-op. */
export async function sendBulkPaymentNudge(userIds: string[]): Promise<Result<{ sent: number; failed: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkPaymentNudge" },
  );
}
