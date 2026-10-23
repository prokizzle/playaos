import Image from "next/image";
import Link from "next/link";

import { UserMenu } from "@/components/user-menu";
import { getCurrentMember } from "@/lib/playaos/current-member";
import { globalBackend } from "@/lib/playaos/flag";
import { createClient } from "@/lib/supabase/server";

interface HeaderUser {
  name: string | null;
  email: string;
  photoUrl: string | null;
}

/** The signed-in user for the header menu. Under `playaos` the legacy session is never read (ADR-103). */
async function loadHeaderUser(): Promise<HeaderUser | null> {
  if (globalBackend() === "playaos") {
    const member = await getCurrentMember();
    return member && { name: member.name, email: member.email, photoUrl: member.profilePhotoPath };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: profile } = await supabase
    .from("profiles")
    .select("name, email, profile_photo_path")
    .eq("id", user.id)
    .single();
  return (
    profile && { name: profile.name, email: profile.email ?? user.email ?? "", photoUrl: profile.profile_photo_path }
  );
}

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const headerUser = await loadHeaderUser();

  return (
    <div
      className="flex min-h-screen flex-col"
      style={{
        backgroundColor: "#fffbeb",
        backgroundImage: "radial-gradient(#fde68a 1.5px, transparent 1.5px)",
        backgroundSize: "28px 28px",
      }}
    >
      {/* Top navbar */}
      <nav className="sticky top-0 z-40 flex items-center justify-between border-amber-200/60 border-b bg-amber-50/80 px-4 py-3 backdrop-blur-sm">
        <Link href="/" aria-label="Waffles & House home">
          <Image src="/wafflecamp.webp" alt="Waffles & House" width={120} height={120} className="rounded-xl" />
        </Link>
        {headerUser && (
          <UserMenu
            name={headerUser.name ?? ""}
            email={headerUser.email}
            photoUrl={headerUser.photoUrl}
            backend={globalBackend()}
          />
        )}
      </nav>

      {/* Page content */}
      <main className="flex flex-1 flex-col items-center px-4 py-8">{children}</main>

      {/* Footer */}
      <footer className="flex justify-center gap-4 py-6 text-base-content/60 text-sm">
        <Link href="/terms" className="hover:text-base-content hover:underline">
          Terms of Service
        </Link>
        <span>·</span>
        <Link href="/privacy" className="hover:text-base-content hover:underline">
          Privacy Policy
        </Link>
        <span>·</span>
        <Link href="/support" className="hover:text-base-content hover:underline">
          Support
        </Link>
        <span>·</span>
        <Link href="/delete-account" className="hover:text-base-content hover:underline">
          Delete My Data
        </Link>
      </footer>
    </div>
  );
}
