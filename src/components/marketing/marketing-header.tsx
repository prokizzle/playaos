import Link from "next/link";

import { MarketingLogo } from "@/components/marketing/marketing-logo";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";
import { CAMP_REQUEST_MAILTO } from "@/lib/marketing/camp-request";

const NAV_LINKS = [
  { label: "Features", href: "/features" },
  { label: "AI Beta", href: "/ai" },
  { label: "Developers", href: "/developers" },
  { label: "Directory", href: "/directory" },
  { label: "Packing", href: "/packing" },
  { label: "Pricing", href: "/pricing" },
  { label: "Blog", href: "/blog" },
  { label: "About", href: "/about" },
] as const;

export function MarketingHeader() {
  const loginUrl = getMarketingLoginUrl();
  return (
    <header className="sticky top-0 z-50 border-[var(--playa-ember)]/15 border-b bg-[var(--playa-night)]/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 w-full max-w-7xl items-center justify-between px-4 lg:px-8">
        <Link href="/" className="flex items-center gap-2 text-[var(--playa-alkali)]">
          <MarketingLogo className="h-8 w-8" priority />
          <span className="playa-display font-semibold text-xl">PlayaOS</span>
        </Link>

        <nav className="hidden items-center gap-6 md:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="font-medium text-[var(--playa-alkali)]/75 text-sm transition hover:text-[var(--playa-alkali)]"
            >
              {link.label}
            </Link>
          ))}
          <a
            href="https://playaos.app/docs"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[var(--playa-alkali)]/75 text-sm transition hover:text-[var(--playa-alkali)]"
          >
            Developer Docs
          </a>
        </nav>

        <div className="hidden items-center gap-3 md:flex">
          <a
            href={loginUrl}
            className="font-medium text-[var(--playa-alkali)]/80 text-sm transition hover:text-[var(--playa-alkali)]"
          >
            Log in
          </a>
          <a
            href={CAMP_REQUEST_MAILTO}
            className="inline-flex items-center justify-center rounded-full bg-[var(--playa-ember)] px-5 py-2 font-semibold text-[var(--playa-night)] text-sm transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2"
          >
            Request a camp
          </a>
        </div>

        <details className="dropdown dropdown-end md:hidden">
          <summary
            aria-label="Open menu"
            className="flex h-10 w-10 cursor-pointer list-none items-center justify-center rounded-lg text-[var(--playa-alkali)] [&::-webkit-details-marker]:hidden"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </summary>
          <ul className="menu dropdown-content z-10 mt-3 w-52 rounded-box border border-[var(--playa-ember)]/15 bg-[var(--playa-night)] p-2 text-[var(--playa-alkali)] shadow-lg">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
            <li>
              <a href="https://playaos.app/docs" target="_blank" rel="noopener noreferrer">
                Developer Docs
              </a>
            </li>
            <li className="mt-2 border-[var(--playa-ember)]/15 border-t pt-2">
              <a href={loginUrl}>Log in</a>
            </li>
            <li>
              <a href={CAMP_REQUEST_MAILTO} className="bg-[var(--playa-ember)] font-semibold text-[var(--playa-night)]">
                Request a camp
              </a>
            </li>
          </ul>
        </details>
      </div>
    </header>
  );
}
