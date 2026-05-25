import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { getPlatformUser } from "@/lib/auth/platform";

import { WaitlistForm } from "./waitlist-form";

export const metadata: Metadata = { title: "Join Waitlist | PlayaOS" };

export default async function WaitlistPage(): Promise<React.JSX.Element> {
  const user = await getPlatformUser();
  if (user) redirect("/orgs/new");

  return (
    <div className="flex min-h-screen items-center justify-center bg-base-200">
      <WaitlistForm />
    </div>
  );
}
