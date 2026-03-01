import Image from "next/image";
import Link from "next/link";

import { SignOutButton } from "@/components/sign-out-button";
import { getLogoProps } from "@/lib/sanity/site-settings";
import { createClient } from "@/lib/supabase/server";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const [supabase, logo] = await Promise.all([createClient(), getLogoProps()]);
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return (
    <div data-theme="lemonade" className="min-h-screen bg-base-100">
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
