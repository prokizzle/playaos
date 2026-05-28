import Link from "next/link";
import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { getAuthSignInSettings } from "@playa-os/portal-data/settings/auth-sign-in";
import { LogIn } from "lucide-react";

import { AuthSignInToggles } from "./auth-sign-in-toggles";

/**
 * Sign-in options — Super Admin only.
 * Enable or disable Google/Apple Sign-In on the login page. Disabled by default.
 */
export default async function AuthSettingsPage() {
  const { role, orgId } = await requireOrgContext();

  if (role !== "super_admin") redirect("/admin/dashboard");

  const settings = await getAuthSignInSettings(orgId);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Sign-in options</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Control which sign-in methods appear on the login page. Both are disabled by default; enable after configuring
          the provider in Supabase Dashboard (Authentication → Providers).
        </p>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <LogIn className="h-5 w-5" />
            Social sign-in
          </h2>
          <AuthSignInToggles settings={settings} />
        </div>
      </div>
    </div>
  );
}
