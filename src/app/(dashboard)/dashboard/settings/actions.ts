"use server";

import { redirect } from "next/navigation";

import { deactivateGlobalAccount, revokeAllPublicApiKeys, updateGlobalAccount } from "@playa-os/db";
import { logError } from "@playa-os/portal-infra/errors/logger";

import { invalidate } from "@/lib/cache/invalidate";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

const MAX_NAME_LEN = 100;

export async function updateName(formData: FormData) {
  const account = await requirePublicAccount();

  const rawFirst = formData.get("firstName");
  const rawLast = formData.get("lastName");

  const firstName = typeof rawFirst === "string" ? rawFirst.trim() || null : null;
  const lastName = typeof rawLast === "string" ? rawLast.trim() || null : null;

  // Reject over-length input rather than truncating silently.
  if ((firstName && firstName.length > MAX_NAME_LEN) || (lastName && lastName.length > MAX_NAME_LEN)) return;

  await updateGlobalAccount(account.id, { firstName, lastName });
  invalidate.dashboardSettings();
}

export async function deleteAccount() {
  const account = await requirePublicAccount();
  // Deactivation is the primary intent — do it first so a key-revoke failure
  // can't block it. Revoking the account's pk_user_* keys is best-effort cleanup
  // (a leaked token shouldn't outlive the account once a verifier is wired in
  // M6.8, which also checks account status).
  await deactivateGlobalAccount(account.id);
  try {
    await revokeAllPublicApiKeys(account.id);
  } catch (err) {
    logError(err instanceof Error ? err : new Error("revokeAllPublicApiKeys failed"), {
      action: "dashboard/settings/deleteAccount.revokeKeys",
      extra: { accountId: account.id },
    });
  }
  redirect("/");
}
