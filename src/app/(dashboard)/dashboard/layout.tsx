import type { ReactNode } from "react";

import Link from "next/link";

import { PlayaLogo } from "@/components/marketing/playa-logo";
import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

import { SignOutButton } from "./sign-out-button";

// Reads the session (cookies) → always rendered per-request.
export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Guards every /dashboard route — redirects to login when signed out.
  const account = await requirePublicAccount();

  return (
    <div className="flex min-h-screen flex-col bg-base-200">
      <header className="border-base-300 border-b bg-base-100">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 lg:px-8">
          <Link href="/dashboard" className="flex items-center gap-2 font-semibold text-base-content">
            <PlayaLogo className="h-7 w-7 text-primary" />
            PlayaOS
          </Link>
          <div className="flex items-center gap-3">
            {account.email ? (
              <span className="hidden text-base-content/60 text-sm sm:inline">{account.email}</span>
            ) : null}
            <Link
              href="/dashboard/settings"
              className="hidden text-base-content/60 text-sm hover:text-base-content sm:inline"
            >
              Settings
            </Link>
            <SignOutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 lg:px-8">{children}</main>
    </div>
  );
}
