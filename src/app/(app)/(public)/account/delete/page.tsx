import { redirect } from "next/navigation";

import { LOGIN_PATH } from "@playa-os/portal-data/contracts/login-redirect";
import type { Metadata } from "next";

import { requireOrgContext } from "@/lib/auth/clerk";

import { DeleteAccountForm } from "./delete-account-form";

export const metadata: Metadata = {
  title: "Delete Account | Camp",
  description: "Permanently delete your camp account.",
};

export default async function AccountDeletePage() {
  try {
    await requireOrgContext();
  } catch {
    redirect(`${LOGIN_PATH}?redirect=${encodeURIComponent("/account/delete")}`);
  }

  return (
    <div className="w-full max-w-lg">
      <div className="prose prose-sm mb-6">
        <h1>Delete my account</h1>
        <p>Permanently delete your account and all associated data. This cannot be undone.</p>
      </div>
      <DeleteAccountForm />
    </div>
  );
}
