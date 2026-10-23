import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { LOGIN_PATH } from "@/lib/contracts/login-redirect";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createClient } from "@/lib/supabase/server";

import { DeleteAccountForm } from "./delete-account-form";

export const metadata: Metadata = {
  title: "Delete Account | Waffles & House",
  description: "Permanently delete your Waffles & House account.",
};

export default async function AccountDeletePage() {
  redirectToPlayaosPortal("/member/settings/account");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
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
