"use server";

import { assignItemToContainer, createPersonalItem, togglePersonalItemStatus } from "@playa-os/db";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

export async function addItem(formData: FormData) {
  const account = await requirePublicAccount();

  const rawName = formData.get("name");
  const rawCategory = formData.get("category");
  const rawQty = formData.get("qty");

  const name = typeof rawName === "string" ? rawName.trim() : null;
  const category = typeof rawCategory === "string" ? rawCategory.trim() || "other" : "other";
  const qty = Number.parseInt(typeof rawQty === "string" ? rawQty : "1", 10);

  if (!name) return;
  const safeQty = Number.isNaN(qty) || qty <= 0 ? 1 : qty;
  await createPersonalItem(account.id, { name, category, qty: safeQty });
  invalidate.dashboardPacking();
}

export async function toggleItem(itemId: string) {
  const account = await requirePublicAccount();
  await togglePersonalItemStatus(account.id, itemId);
  invalidate.dashboardPacking();
}

export async function assignContainer(itemId: string, containerId: string | null) {
  const account = await requirePublicAccount();
  await assignItemToContainer(account.id, itemId, containerId);
  invalidate.dashboardPacking();
}
