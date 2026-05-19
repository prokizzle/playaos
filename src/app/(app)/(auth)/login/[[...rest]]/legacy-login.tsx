import { getRequestOrg } from "@/lib/org-context.server";
import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { PlatformLoginForm } from "../platform-login-form";
import { PortalLoginForm } from "../portal-login-form";

/**
 * Legacy inline login surface — rendered when `NEXT_PUBLIC_AUTH_APP_ENABLED`
 * is unset / false. Once Phase 2 finishes rollout and Phase 3 cleanup runs,
 * this component (and the sibling form files it imports) get deleted.
 */
export async function LegacyLogin() {
  // LoginPage already verified userId is null and handed us a request whose
  // org context has been read; both are request-cached by Next/Clerk so
  // re-fetching org + auth settings here is free.
  const [org, authSettings] = await Promise.all([getRequestOrg(), getAuthSignInSettings()]);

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
