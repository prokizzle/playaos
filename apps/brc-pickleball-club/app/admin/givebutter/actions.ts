// app/admin/givebutter/actions.ts
"use server";

import { invalidate } from "@/lib/cache";
import { getSession } from "@/lib/playaos/session";

import type { Result } from "./form-state";

export async function createDiscountCode(_prev: Result, formData: FormData): Promise<Result> {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  const campaignId = Number(formData.get("campaignId"));
  const code = String(formData.get("code") ?? "").trim();
  const rawType = formData.get("type");
  const type = rawType === "percentage" ? "percent" : rawType === "fixed" ? "fixed" : null;
  const amount = Number(formData.get("amount"));

  if (!Number.isInteger(campaignId) || campaignId <= 0 || !code || !Number.isFinite(amount) || amount <= 0)
    return { ok: false, reason: "All fields required." };
  if (!type) return { ok: false, reason: "Invalid discount type." };

  try {
    await ctx.client.admin.givebutter.campaigns.discountCodes.create(campaignId, { code, type, value: amount });
    invalidate.adminGivebutter();
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not create discount code." };
  }
}

export async function createTicket(_prev: Result, formData: FormData): Promise<Result> {
  const ctx = await getSession();
  if (!ctx || !["admin", "super_admin"].includes(ctx.claims.role)) return { ok: false, reason: "Unauthorized" };

  const campaignId = Number(formData.get("campaignId"));
  const name = String(formData.get("name") ?? "").trim();
  const rawPrice = formData.get("price");
  if (typeof rawPrice !== "string" || rawPrice.trim() === "") return { ok: false, reason: "Name and price required." };
  const price = Number(rawPrice);
  const quantity = String(formData.get("totalQuantity") ?? "").trim();
  const totalQuantity = quantity ? Number(quantity) : undefined;
  if (totalQuantity !== undefined && (!Number.isInteger(totalQuantity) || totalQuantity <= 0))
    return { ok: false, reason: "Enter a positive whole ticket quantity." };

  if (!Number.isInteger(campaignId) || campaignId <= 0 || !name || !Number.isFinite(price) || price < 0)
    return { ok: false, reason: "Name and price required." };

  try {
    await ctx.client.admin.givebutter.campaigns.tickets.create(campaignId, { name, price, totalQuantity });
    invalidate.adminGivebutter();
    return { ok: true };
  } catch {
    return { ok: false, reason: "Could not create ticket." };
  }
}
