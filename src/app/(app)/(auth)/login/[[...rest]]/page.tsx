import { redirect } from "next/navigation";

import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";

import { getRequestOrg } from "@/lib/org-context.server";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { PlatformLoginForm } from "../platform-login-form";
import { PortalLoginForm } from "../portal-login-form";

export async function generateMetadata(): Promise<Metadata> {
  const org = await getRequestOrg();
  return { title: org ? `Sign in | ${org.name}` : "Sign in | PlayaOS" };
}

export default async function LoginPage() {
  // If already signed in, leave /login immediately — no form flash.
  // Portal: /dashboard (middleware routes to admin/member by role).
  // Platform: /orgs (org picker so the user can pick or register a camp).
  const [{ userId }, org, authSettings] = await Promise.all([auth(), getRequestOrg(), getAuthSignInSettings()]);
  if (userId) redirect(org ? "/dashboard" : "/orgs");

  if (!org) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
        <PlatformLoginForm
          googleEnabled={authSettings.googleEnabled}
          appleEnabled={authSettings.appleEnabled}
          passkeysEnabled={authSettings.passkeysEnabled}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-primary/10 to-secondary/10">
      <PortalLoginForm
        orgName={org.name}
        googleEnabled={authSettings.googleEnabled}
        appleEnabled={authSettings.appleEnabled}
        passkeysEnabled={authSettings.passkeysEnabled}
      />
    </div>
  );
}
