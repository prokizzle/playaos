import type { Metadata } from "next";

import { getAuthSignInSettings } from "@/lib/settings/auth-sign-in";

import { WaitlistForm } from "../waitlist/waitlist-form";
import { SignUpForm } from "./sign-up-form";

const waitlistEnabled = process.env.NEXT_PUBLIC_WAITLIST_ENABLED === "true";

export const metadata: Metadata = {
  title: waitlistEnabled ? "Join Waitlist | PlayaOS" : "Create Account | PlayaOS",
};

export default async function SignUpPage() {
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
