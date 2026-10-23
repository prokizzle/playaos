import { redirect } from "next/navigation";

import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { createClient } from "@/lib/supabase/server";

import { changeEmail, changePassword, setPassword } from "./actions";
import { ConnectedAccountsSection } from "./connected-accounts-section";
import { EmailSection } from "./email-section";
import { PasswordSection } from "./password-section";

export default async function AccountSettingsPage() {
  redirectToPlayaosPortal("/member/settings/account");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const hasPassword = (user.identities ?? []).some((i) => i.provider === "email");

  return (
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Account Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your password, email, and connected accounts</p>
      </div>

      <div className="space-y-6">
        <PasswordSection hasPassword={hasPassword} actions={{ changePassword, setPassword }} />
        <EmailSection currentEmail={user.email ?? ""} actions={{ changeEmail }} />
        <ConnectedAccountsSection identities={user.identities ?? []} />
      </div>
    </div>
  );
}
