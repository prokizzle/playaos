import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { and, eq } from "drizzle-orm";

import { createServerSupabaseClient } from "@/lib/supabase-server";

import { changeEmail, changePassword, setPassword } from "./actions";
import { ConnectedAccountsSection } from "./connected-accounts-section";
import { EmailSection } from "./email-section";
import { PasswordSection } from "./password-section";

export default async function AccountSettingsPage() {
  const { profileId, orgId } = await requireOrgContext();
  const supabase = await createServerSupabaseClient();

  const [profile, userResult] = await Promise.all([
    dbAdmin.query.profiles.findFirst({
      where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
      columns: { email: true },
    }),
    supabase.auth.getUser(),
  ]);

  const hasPassword = userResult.data.user?.user_metadata.has_password === true;
  const email = profile?.email ?? userResult.data.user?.email ?? "";

  return (
    <div className="max-w-2xl">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Account Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your password, email, and connected accounts</p>
      </div>

      <div className="space-y-6">
        <PasswordSection hasPassword={hasPassword} actions={{ changePassword, setPassword }} />
        <EmailSection currentEmail={email} actions={{ changeEmail }} />
        <ConnectedAccountsSection />
        <section className="rounded-box border border-error/30 p-6">
          <h2 className="mb-2 font-semibold text-xl">Delete account</h2>
          <p className="mb-4 text-base-content/70">
            Delete your global PlayaOS account across every camp. Review the retained financial and signed records and
            confirm deletion on the account page.
          </p>
          <a
            className="btn btn-error"
            href={`${(process.env.AUTH_APP_URL ?? `https://auth.${process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app"}`).replace(/\/+$/, "")}/account/delete`}
          >
            Review account deletion
          </a>
        </section>
      </div>
    </div>
  );
}
