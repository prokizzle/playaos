"use server";

import { hasAdminRole } from "@/lib/auth/roles";
import { ForbiddenError, ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { dispatchAdminNotification } from "@/lib/notifications/dispatcher";
import { getPlayaos } from "@/lib/playaos";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
import { resolveBackend } from "@/lib/playaos/flag";
import { getMemberToken } from "@/lib/playaos/token";
import { createServiceClient } from "@/lib/supabase/server";
import type { Enums } from "@/types/database";

type DuesTypeEnum = Enums<"dues_type">;

export interface DuesTypePayor {
  id: string;
  user_id: string;
  name: string;
  email: string | null;
  amount: number;
  paid_at: string | null;
}

const VALID_DUES_TYPES: ReadonlySet<DuesTypeEnum> = new Set([
  "base_dues",
  "standard_dues",
  "supporter_dues",
  "patron_dues",
  "rv_30amp",
  "rv_50amp",
  "donation",
  "other",
] satisfies DuesTypeEnum[]);

export async function getDuesTypePayors(duesType: string, year: number): Promise<Result<DuesTypePayor[]>> {
  return withErrorHandling(
    async () => {
      if (resolveBackend("dues") === "playaos") await requirePlayaosFinance();
      else {
        await requireAuth();
        const isFinanceAdmin = await hasAdminRole("finance");
        if (!isFinanceAdmin) throw new ForbiddenError("Finance admin access required");
      }

      if (!VALID_DUES_TYPES.has(duesType as DuesTypeEnum)) {
        throw new ValidationError(`Invalid dues type: ${duesType}`);
      }
      if (!Number.isInteger(year) || year < 2020 || year > new Date().getFullYear() + 1) {
        throw new ValidationError(`Invalid year: ${year}`);
      }

      // Data access through the facade (PLA-1189); auth + validation stay here.
      const memberToken = await getMemberToken();
      if (!memberToken) throw new ForbiddenError("No session token");
      return getPlayaos(memberToken).dues.listTypePayors({ duesType, year });
    },
    { action: "getDuesTypePayors" },
  );
}

const PAYMENT_URL =
  process.env.NEXT_PUBLIC_GIVEBUTTER_URL ||
  `${process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com"}/member/payments`;

export async function sendPaymentNudge(userId: string): Promise<Result<void>> {
  if (resolveBackend("dues") === "playaos")
    return withErrorHandling(
      async () => {
        const result = await (await requirePlayaosFinance()).finance.operate({ action: "nudge", memberIds: [userId] });
        if (result.failed) throw new Error("Payment reminder could not be sent");
      },
      { action: "sendPaymentNudge" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { data, error } = await supabase
        .from("user_payment_status")
        .select("user_id, name, email, amount_owed, amount_paid")
        .eq("user_id", userId)
        .single();

      if (error || !data) throw new Error("Member not found");
      if (!data.email || !data.name) throw new Error("Member missing email or name");

      const balance = (data.amount_owed || 0) - (data.amount_paid || 0);

      await dispatchAdminNotification({
        type: "payment_nudge",
        payload: {
          memberId: data.user_id ?? undefined,
          pushUserId: data.user_id,
          email: data.email,
          name: data.name,
          balance,
          paymentUrl: PAYMENT_URL,
        },
      });
    },
    { action: "sendPaymentNudge" },
  );
}

export async function sendBulkPaymentNudge(userIds: string[]): Promise<Result<{ sent: number; failed: number }>> {
  if (resolveBackend("dues") === "playaos")
    return withErrorHandling(
      async () => {
        const result = await (await requirePlayaosFinance()).finance.operate({ action: "nudge", memberIds: userIds });
        return { sent: result.sent ?? 0, failed: result.failed ?? 0 };
      },
      { action: "sendBulkPaymentNudge" },
    );
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = createServiceClient();

      const { data, error } = await supabase
        .from("user_payment_status")
        .select("user_id, name, email, amount_owed, amount_paid")
        .in("user_id", userIds);

      if (error || !data) throw new Error("Failed to fetch member payment data");

      const bulkResult = await dispatchAdminNotification({
        type: "payment_nudge_bulk",
        payload: { members: data, paymentUrl: PAYMENT_URL },
      });

      if (!bulkResult) {
        throw new Error("Bulk payment nudge dispatch returned no result");
      }

      return { sent: bulkResult.succeeded, failed: bulkResult.failed };
    },
    { action: "sendBulkPaymentNudge" },
  );
}
