import type { Metadata } from "next";

import { WaitlistForm } from "./waitlist-form";

export const metadata: Metadata = { title: "Join Waitlist | PlayaOS" };

export default function WaitlistPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <WaitlistForm />
    </div>
  );
}
