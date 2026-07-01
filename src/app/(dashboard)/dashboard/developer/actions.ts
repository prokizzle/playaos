"use server";

import { createPublicApiKey, revokePublicApiKey } from "@playa-os/db";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

export async function createKey(label: string): Promise<string> {
  const account = await requirePublicAccount();
  const trimmed = label?.trim() || "Unnamed key";
  const safeLabel = trimmed.length > 256 ? trimmed.slice(0, 256) : trimmed;
  const { raw } = await createPublicApiKey(account.id, safeLabel);
  invalidate.dashboardDeveloper();
  return raw;
}

export async function revokeKey(keyId: string): Promise<void> {
  const account = await requirePublicAccount();
  await revokePublicApiKey(account.id, keyId);
  invalidate.dashboardDeveloper();
}
