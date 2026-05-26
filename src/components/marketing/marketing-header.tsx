"use client";

import Link from "next/link";

import { Button } from "@playaos/ui-kit";

import { PlayaLogo } from "@/components/marketing/playa-logo";

const NAV_LINKS = [
  { label: "Features", href: "/features" },
  { label: "Pricing", href: "/pricing" },
  { label: "About", href: "/about" },
] as const;

export interface MarketingHeaderProps {
  appUrl: string;
}

export function MarketingHeader({ appUrl }: MarketingHeaderProps) {
  return (
    <header className="navbar sticky top-0 z-50 border-base-200 border-b bg-base-100 px-4 lg:px-8">
      <div className="mx-auto flex w-full max-w-7xl items-center justify-between">
        <div className="flex-none">
          <Link href="/" className="flex items-center gap-2 font-bold text-primary text-xl">
            <PlayaLogo className="h-8 w-8" />
            PlayaOS
          </Link>
        </div>

        <nav className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map((link) => (
            <Button asChild variant="ghost" size="sm" key={link.href} className="font-medium text-base">
              <Link href={link.href}>{link.label}</Link>
            </Button>
          ))}
          <Button asChild variant="ghost" size="sm" className="font-medium text-base">
            <a href="https://docs.playaos.app" target="_blank" rel="noopener noreferrer">
              Developer Docs
            </a>
          </Button>
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <Button asChild variant="ghost" size="sm">
            <a href={`${appUrl}/login`}>Log in</a>
          </Button>
          <Button asChild variant="primary" size="sm">
            <a href={`${appUrl}/login`}>Get Started</a>
          </Button>
        </div>

        <details className="dropdown dropdown-end md:hidden">
          <summary
            aria-label="Open menu"
            className="btn btn-ghost btn-square list-none [&::-webkit-details-marker]:hidden"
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
          <ul className="menu dropdown-content z-10 mt-3 w-52 rounded-box bg-base-100 p-2 shadow-lg">
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href}>{link.label}</Link>
              </li>
            ))}
            <li>
              <a href="https://docs.playaos.app" target="_blank" rel="noopener noreferrer">
                Developer Docs
              </a>
            </li>
            <li className="mt-2 border-base-200 border-t pt-2">
              <a href={`${appUrl}/login`}>Log in</a>
            </li>
            <li>
              <a href={`${appUrl}/login`} className="bg-primary text-primary-content">
                Get Started
              </a>
            </li>
          </ul>
        </details>
      </div>
    </header>
  );
}
