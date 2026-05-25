import Image from "next/image";
import Link from "next/link";

import { logError } from "@playa-os/portal-infra/errors/logger";

import { SignOutButton } from "@/components/sign-out-button";
import { getLogoProps } from "@/lib/branding/site-images";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const logo = getLogoProps();
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error && !isMissingSessionError(error)) {
    logError(error, { action: "public-layout.auth" });
    throw error;
  }

  return (
    <div className="min-h-screen">
      <main className="container flex flex-col items-center px-4 py-8">
        {/* Logo */}
        <div className="mb-8">
          <Image src={logo.src} alt={logo.alt} width={200} height={200} className="rounded-2xl" />
        </div>

        {/* Page content */}
        {children}

        {/* Sign out link */}
        {user && (
          <div className="mt-8">
            <SignOutButton
              redirectTo="/apply"
              className="text-base-content/60 text-sm underline hover:text-base-content"
            />
          </div>
        )}

        {/* Footer links */}
        <footer className="mt-12 flex gap-4 text-base-content/60 text-sm">
          <Link href="/terms" className="hover:text-base-content hover:underline">
            Terms of Service
          </Link>
          <span>·</span>
          <Link href="/privacy" className="hover:text-base-content hover:underline">
            Privacy Policy
          </Link>
          <span>·</span>
          <Link href="/delete-account" className="hover:text-base-content hover:underline">
            Delete My Data
          </Link>
        </footer>
      </main>
    </div>
  );
}

function isMissingSessionError(error: Error): boolean {
  return error.name === "AuthSessionMissingError" || error.message.toLowerCase().includes("auth session missing");
}
