"use client";

import { useState } from "react";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Menu, X } from "lucide-react";

import type { SiteSettings } from "@/lib/sanity/types";

const DEFAULT_NAV_LINKS = [
  { _key: "home", label: "Home", href: "/" },
  { _key: "about", label: "About", href: "/about" },
  { _key: "events", label: "Events", href: "/events" },
  { _key: "gallery", label: "Gallery", href: "/gallery" },
];

const DEFAULT_CTA = { label: "Join Us", href: "/join" };

interface MarketingNavProps {
  settings: SiteSettings | null;
  isLoggedIn?: boolean;
}

export function MarketingNav({ settings, isLoggedIn }: MarketingNavProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const pathname = usePathname();

  const navLinks = settings?.navLinks ?? DEFAULT_NAV_LINKS;
  const ctaButton = settings?.ctaButton ?? DEFAULT_CTA;

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname.startsWith(href);
  }

  return (
    <header className="fixed top-0 right-0 left-0 z-50">
      <div className="mx-4 mt-4 border border-base-300/50 bg-base-100/90 shadow-lg backdrop-blur-md md:mx-8">
        <nav className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <Link href="/" className="flex items-center gap-3 transition-opacity duration-200 hover:opacity-80">
            <Image
              src="/images/marketing/logo-small.png"
              alt="Waffles & House logo"
              width={44}
              height={44}
              className="h-11 w-11"
            />
            <span className="font-bold text-lg tracking-tight">Waffles & House</span>
          </Link>

          <div className="hidden items-center gap-1 md:flex">
            {navLinks.map((link) => (
              <Link
                key={link._key}
                href={link.href}
                className={`px-4 py-2 font-medium text-sm transition-colors duration-200 ${
                  isActive(link.href) ? "bg-primary text-primary-content" : "hover:bg-base-200"
                }`}
              >
                {link.label}
              </Link>
            ))}
            <Link
              href={ctaButton.href}
              className="ml-2 bg-secondary px-5 py-2 font-bold text-secondary-content text-sm transition-colors duration-200 hover:bg-primary hover:text-primary-content"
            >
              {ctaButton.label}
            </Link>
            {isLoggedIn ? (
              <Link href="/member/dashboard" className="btn btn-primary btn-sm ml-2 whitespace-nowrap">
                Dashboard
              </Link>
            ) : (
              <Link
                href="/login"
                className="ml-1 px-4 py-2 text-base-content/70 text-sm transition-colors duration-200 hover:text-base-content"
              >
                Login
              </Link>
            )}
          </div>

          <button
            type="button"
            className="flex h-11 w-11 cursor-pointer items-center justify-center transition-colors duration-200 hover:bg-base-200 md:hidden"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </nav>

        {mobileMenuOpen && (
          <div className="border-base-300/50 border-t px-6 py-4 md:hidden">
            <div className="flex flex-col gap-1">
              {navLinks.map((link) => (
                <Link
                  key={link._key}
                  href={link.href}
                  className={`px-4 py-3 font-medium text-lg transition-colors duration-200 ${
                    isActive(link.href) ? "bg-primary text-primary-content" : "hover:bg-base-200"
                  }`}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {link.label}
                </Link>
              ))}
              <Link
                href={ctaButton.href}
                className="mt-2 bg-secondary px-4 py-3 text-center font-bold text-lg text-secondary-content transition-colors duration-200 hover:bg-primary hover:text-primary-content"
                onClick={() => setMobileMenuOpen(false)}
              >
                {ctaButton.label}
              </Link>
              {isLoggedIn ? (
                <Link
                  href="/member/dashboard"
                  className="mt-2 bg-primary px-4 py-3 text-center font-bold text-lg text-primary-content transition-colors duration-200 hover:bg-primary/90"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Dashboard
                </Link>
              ) : (
                <Link
                  href="/login"
                  className="px-4 py-3 text-base-content/70 text-lg transition-colors duration-200 hover:text-base-content"
                  onClick={() => setMobileMenuOpen(false)}
                >
                  Member Login
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
