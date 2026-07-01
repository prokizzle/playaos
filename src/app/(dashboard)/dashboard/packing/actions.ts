"use server";

import { createPackingCatalogItem, type PackingCategory, voteOnCatalogItem } from "@playa-os/db";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

const VALID_CATEGORIES = [
  "shelter",
  "kitchen",
  "hydration",
  "power",
  "lighting",
  "clothing",
  "first_aid",
  "tools",
  "bike",
  "comfort",
  "other",
] as const;

export async function submitItem(formData: FormData) {
  const account = await requirePublicAccount();

  const rawName = formData.get("name");
  const rawCategory = formData.get("category");
  const rawDescription = formData.get("description");
  const rawTags = formData.get("tags");

  const name = typeof rawName === "string" ? rawName.trim() : null;
  const categoryStr = typeof rawCategory === "string" ? rawCategory.trim() : null;
  const description = typeof rawDescription === "string" ? rawDescription.trim() : null;
  const tagsStr = typeof rawTags === "string" ? rawTags.trim() : "";

  const isValidCategory = (VALID_CATEGORIES as readonly string[]).includes(categoryStr ?? "");
  const category = isValidCategory ? (categoryStr as PackingCategory) : null;

  if (!name || !category) return;
  // This writes to the SHARED public catalog — bound the free-text fields so a
  // single account can't spam huge names/descriptions/tag lists.
  if (name.length > 120) return;
  if (description && description.length > 1000) return;
  // Bound the raw tag string before splitting so a huge payload isn't processed.
  if (tagsStr.length > 500) return;
  const tags = tagsStr
    ? tagsStr
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
    : [];
  if (tags.length > 15 || tags.some((t) => t.length > 40)) return;

  await createPackingCatalogItem(account.id, {
    name,
    category,
    description: description || null,
    tags,
  });
  invalidate.dashboardPacking();
}

export async function voteItem(catalogItemId: string, value: 1 | -1) {
  // Guard the client-supplied value at runtime — the 1 | -1 type isn't enforced
  // across the server-action boundary.
  if (value !== 1 && value !== -1) return;
  const account = await requirePublicAccount();
  await voteOnCatalogItem(account.id, catalogItemId, value);
  invalidate.dashboardPacking();
}
