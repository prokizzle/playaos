// app/admin/givebutter/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import type { Result } from "./form-state";

export async function createDiscountCode(
  _prev: Result,
  formData: FormData,
): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const campaignId = Number(formData.get("campaignId"));
  const code = String(formData.get("code") ?? "").trim();
  const rawType = formData.get("type");
  const type = rawType === "percentage" ? "percent" : rawType === "fixed" ? "fixed" : null;
  const amount = Number(formData.get("amount"));

  if (!campaignId || !code || !amount) return { ok: false, reason: "All fields required." };
  if (!type) return { ok: false, reason: "Invalid discount type." };

  try {
    await playaos.admin.givebutter.campaigns.discountCodes.create(
      campaignId,
      { code, type, value: amount },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/admin/givebutter");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not create discount code." };
  }
}

export async function createTicket(
  _prev: Result,
  formData: FormData,
): Promise<Result> {
  const ctx = await getSession();
  if (!ctx) return { ok: false, reason: "Unauthorized" };

  const campaignId = Number(formData.get("campaignId"));
  const name = String(formData.get("name") ?? "").trim();
  const price = Number(formData.get("price"));
  const totalQuantity = Number(formData.get("totalQuantity")) || undefined;

  if (!campaignId || !name || !price) return { ok: false, reason: "Name and price required." };

  try {
    await playaos.admin.givebutter.campaigns.tickets.create(
      campaignId,
      { name, price, totalQuantity },
      { accessToken: ctx.session.accessToken },
    );
    revalidatePath("/admin/givebutter");
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not create ticket." };
  }
}
