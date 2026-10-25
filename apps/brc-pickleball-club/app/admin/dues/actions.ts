"use server";

import { z } from "zod";
import { readAdminCampYear } from "@/lib/playaos/admin-context";
import { getSession } from "@/lib/playaos/session";
import { readAdminDuesSnapshot } from "@/lib/playaos/admin-dues";

const paymentSchema = z
  .object({
    payerId: z.string().uuid(),
    amount: z.number().finite().positive().max(99999999.99),
    method: z.enum(["cash", "check", "bank_transfer", "other"]),
    expectedScope: z.string().min(1),
  })
  .strict();
type Result = { ok: true; reason?: string } | { ok: false; reason: string };

export async function recordManualPayment(_prev: Result, formData: FormData): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };
  const parsed = paymentSchema.safeParse({
    payerId: formData.get("payerId"),
    amount: Number(formData.get("amount")),
    method: formData.get("paymentMethod"),
    expectedScope: formData.get("expectedScope"),
  });
  if (!parsed.success) return { ok: false, reason: "Select a payer, payment method, and valid positive amount." };
  try {
    const year = await readAdminCampYear(ctx);
    if (`${ctx.claims.orgId}:${ctx.claims.profileId}:${year}` !== parsed.data.expectedScope) {
      return { ok: false, reason: "The signed-in administrator or camp year changed. Reload this page." };
    }
    const paymentPage = await ctx.client.payments.adminPage({ year });
    if (paymentPage.year !== year || !paymentPage.membersForPayment.some((payer) => payer.id === parsed.data.payerId)) {
      return { ok: false, reason: "This payer is unavailable for manual payments." };
    }
    await ctx.client.payments.adminOperation({
      action: "manual_payment",
      payerId: parsed.data.payerId,
      amount: parsed.data.amount,
      method: parsed.data.method,
      year,
    });
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not confirm the manual payment. Reload records before trying again." };
  }
}

export async function reloadDuesRecords(expectedScope: string) {
  const ctx = await getSession();
  if (!ctx) return { ok: false as const, reason: "Unauthorized" };
  try {
    const year = await readAdminCampYear(ctx);
    if (`${ctx.claims.orgId}:${ctx.claims.profileId}:${year}` !== expectedScope)
      return { ok: false as const, reason: "The signed-in administrator or camp year changed. Reload this page." };
    return { ok: true as const, ...(await readAdminDuesSnapshot(ctx, year)) };
  } catch {
    return { ok: false as const, reason: "Dues records are unavailable. Retry loading before another write." };
  }
}
