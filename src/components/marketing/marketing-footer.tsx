import Link from "next/link";

import { PlayaLogo } from "@/components/marketing/playa-logo";

export interface MarketingFooterProps {
  appUrl: string;
}

export function MarketingFooter({ appUrl }: MarketingFooterProps) {
  const currentYear = new Date().getFullYear();

  return (
    <footer className="mt-auto bg-base-200">
      <div className="mx-auto max-w-7xl px-4 py-12 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="col-span-1 md:col-span-2">
            <Link href="/" className="flex items-center gap-2 font-bold text-primary text-xl">
              <PlayaLogo className="h-7 w-7" />
              PlayaOS
            </Link>
            <p className="mt-3 max-w-sm text-base-content/70 text-sm">
              The operating system for camps. Manage members, shelters, shifts, payments, and more from a single
              platform.
            </p>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-base-content/50 text-sm uppercase tracking-wider">Product</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/features" className="text-base-content/70 transition hover:text-base-content">
                  Features
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="text-base-content/70 transition hover:text-base-content">
                  Pricing
                </Link>
              </li>
              <li>
                <a href={`${appUrl}/login`} className="text-base-content/70 transition hover:text-base-content">
                  Log in
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-base-content/50 text-sm uppercase tracking-wider">Company</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link href="/about" className="text-base-content/70 transition hover:text-base-content">
                  About
                </Link>
              </li>
              <li>
                <Link href="/terms" className="text-base-content/70 transition hover:text-base-content">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="text-base-content/70 transition hover:text-base-content">
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 border-base-300 border-t pt-6 text-center text-base-content/50 text-sm">
          &copy; {currentYear} PlayaOS. All rights reserved.
        </div>
      </div>
    </footer>
  );
}
