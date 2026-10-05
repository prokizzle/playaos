import Link from "next/link";

import { MarketingLogo } from "@/components/marketing/marketing-logo";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";

export function MarketingFooter() {
  const currentYear = new Date().getFullYear();
  const loginUrl = getMarketingLoginUrl();

  return (
    <footer className="mt-auto bg-[var(--playa-night-deep)] text-[var(--playa-alkali)]">
      <div className="mx-auto max-w-7xl px-4 py-14 lg:px-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
          <div className="col-span-1 md:col-span-2">
            <Link href="/" className="flex items-center gap-2 text-[var(--playa-alkali)]">
              <MarketingLogo className="h-7 w-7" />
              <span className="playa-display font-semibold text-xl">PlayaOS</span>
            </Link>
            <p className="mt-3 max-w-sm text-[var(--playa-alkali)]/65 text-sm leading-relaxed">
              The operating system for Burning Man theme camps. Roster, dues, shelter, and shifts for getting your crew
              to the playa and home again, from build week to strike.
            </p>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-wider">Product</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/features"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Features
                </Link>
              </li>
              <li>
                <Link href="/ai" className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]">
                  AI Beta
                </Link>
              </li>
              <li>
                <Link
                  href="/developers"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Developers
                </Link>
              </li>
              <li>
                <Link
                  href="/agents"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Agent Setup
                </Link>
              </li>
              <li>
                <Link
                  href="/pricing"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Pricing
                </Link>
              </li>
              <li>
                <Link href="/faq" className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]">
                  FAQ
                </Link>
              </li>
              <li>
                <a
                  href={loginUrl}
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Log in
                </a>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="mb-3 font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-wider">Company</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <Link
                  href="/blog"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Blog
                </Link>
              </li>
              <li>
                <Link
                  href="/about"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  About
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="text-[var(--playa-alkali)]/65 transition hover:text-[var(--playa-alkali)]"
                >
                  Privacy Policy
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-12 border-[var(--playa-alkali)]/10 border-t pt-6">
          <p className="max-w-4xl text-[var(--playa-alkali)]/65 text-sm leading-relaxed">
            PlayaOS is an independent product and is not affiliated with, endorsed by, sponsored by, or connected to
            Burning Man Project. &ldquo;Burning Man&rdquo; and &ldquo;Black Rock City&rdquo; are trademarks of Burning
            Man Project, used here only descriptively to identify the community and event our software serves. The
            Burning Man symbol and other Burning Man logos and designs are not used.
          </p>
          <p className="mt-4 text-[var(--playa-alkali)]/65 text-sm">
            &copy; {currentYear} PlayaOS. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}
