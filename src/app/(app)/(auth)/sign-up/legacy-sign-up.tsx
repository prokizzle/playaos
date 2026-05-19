import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { WaitlistForm } from "../waitlist/waitlist-form";
import { SignUpForm } from "./sign-up-form";

const waitlistEnabled = process.env.NEXT_PUBLIC_WAITLIST_ENABLED === "true";

/**
 * Legacy inline sign-up surface — rendered when `NEXT_PUBLIC_AUTH_APP_ENABLED`
 * is unset / false. Once Phase 2 finishes rollout and Phase 3 cleanup runs,
 * this component (and the sibling form files it imports) get deleted.
 */
export async function LegacySignUp() {
  if (waitlistEnabled) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-base-200">
        <WaitlistForm />
      </div>
    );
  }

  const authSettings = await getAuthSignInSettings();

  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <SignUpForm googleEnabled={authSettings.googleEnabled} appleEnabled={authSettings.appleEnabled} />
    </div>
  );
}
