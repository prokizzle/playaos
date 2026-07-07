import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Button } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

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
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <Button asChild variant="ghost" size="sm" className="mb-4 gap-1">
          <Link href="/member/settings">
            <ArrowLeft className="h-4 w-4" />
            Settings
          </Link>
        </Button>
        <h1 className="font-bold text-3xl">Account Settings</h1>
        <p className="mt-2 text-base-content/60">Manage your password, email, and connected accounts</p>
      </div>

      <div className="space-y-6">
        <PasswordSection hasPassword={hasPassword} actions={{ changePassword, setPassword }} />
        <EmailSection currentEmail={email} actions={{ changeEmail }} />
        <ConnectedAccountsSection />
      </div>
    </div>
  );
}
