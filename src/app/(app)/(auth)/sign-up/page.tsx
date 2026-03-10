import type { Metadata } from "next";

import { WaitlistForm } from "../waitlist/waitlist-form";
import { SignUpForm } from "./sign-up-form";

const waitlistEnabled = process.env.NEXT_PUBLIC_WAITLIST_ENABLED === "true";

export const metadata: Metadata = {
  title: waitlistEnabled ? "Join Waitlist | PlayaOS" : "Create Account | PlayaOS",
};

export default function SignUpPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      {waitlistEnabled ? <WaitlistForm /> : <SignUpForm />}
    </div>
  );
}
