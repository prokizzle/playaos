"use server";

import { redirect } from "next/navigation";

import { deactivateGlobalAccount, updateGlobalAccount } from "@playa-os/db";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

export async function updateName(formData: FormData) {
  const account = await requirePublicAccount();

  const rawFirst = formData.get("firstName");
  const rawLast = formData.get("lastName");

  const firstName = typeof rawFirst === "string" ? rawFirst.trim() || null : null;
  const lastName = typeof rawLast === "string" ? rawLast.trim() || null : null;

  await updateGlobalAccount(account.id, { firstName, lastName });
  invalidate.dashboardSettings();
}

export async function deleteAccount() {
  const account = await requirePublicAccount();
  await deactivateGlobalAccount(account.id);
  redirect("/");
}
