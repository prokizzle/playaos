import Link from "next/link";
import { redirect } from "next/navigation";

import { LogIn } from "lucide-react";

import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";
import { createClient } from "@/lib/supabase/server";

import { AuthSignInToggles } from "./auth-sign-in-toggles";

/**
 * Sign-in options — Super Admin only.
 * Enable or disable Google/Apple Sign-In on the login page. Disabled by default.
 */
export default async function AuthSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!profile || profile.role !== "super_admin") redirect("/admin/dashboard");

  const settings = await getAuthSignInSettings();

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/settings" className="text-primary text-sm hover:underline">
          ← Advanced Settings
        </Link>
        <h1 className="mt-2 font-bold text-2xl">Sign-in options</h1>
        <p className="mt-1 text-base-content/60 text-sm">
          Control which sign-in methods appear on the login page. Both are disabled by default; enable after
          configuring the provider in Supabase Dashboard (Authentication → Providers).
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
