import Image from "next/image";
import Link from "next/link";

import { getLogoProps } from "@/lib/branding/site-images";

export default async function PublicLayout({ children }: { children: React.ReactNode }) {
  const logo = getLogoProps();

  return (
    <div className="min-h-screen">
      <main className="container flex flex-col items-center px-4 py-8">
        {/* Logo */}
        <div className="mb-8">
          <Image src={logo.src} alt={logo.alt} width={200} height={200} className="rounded-2xl" />
        </div>

        {/* Page content */}
        {children}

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
          <Link href="/support" className="hover:text-base-content hover:underline">
            Support
          </Link>
        </footer>
      </main>
    </div>
  );
}
