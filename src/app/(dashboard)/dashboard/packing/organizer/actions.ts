"use server";

import { assignItemToContainer, createContainer, createPersonalItem, togglePersonalItemStatus } from "@playa-os/db";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

const CONTAINER_TYPES = ["hdx_tote", "suitcase", "box", "bag", "other"];

export async function addContainer(formData: FormData) {
  const account = await requirePublicAccount();

  const rawName = formData.get("name");
  const rawType = formData.get("type");
  const rawSize = formData.get("size");

  const name = typeof rawName === "string" ? rawName.trim() : null;
  if (!name || name.length > 100) return;

  const typeStr = typeof rawType === "string" ? rawType.trim() : "other";
  const type = CONTAINER_TYPES.includes(typeStr) ? typeStr : "other";
  const size = typeof rawSize === "string" && rawSize.trim() ? rawSize.trim().slice(0, 60) : null;

  await createContainer(account.id, { name, type, size });
  invalidate.dashboardPacking();
}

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
