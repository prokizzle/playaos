"use client";

import type React from "react";

import Image from "next/image";
import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

export interface LandingViewProps {
  title: string;
  subtitle: string;
  description: string;
  perks: string[];
  applyButtonText: string;
  loginButtonText: string;
  statusText: string;
  statusLinkText: string;
  logoSrc?: string;
  heroSrc?: string;
}

const focusRing =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-2";
const transition = "transition-colors duration-200";

/**
 * Marketing landing for Burning Man camp. UI Pro Max: a11y, 44px touch targets,
 * SVG icons only, 150–300ms transitions, semantic HTML, no layout shift on hover.
 */
export function LandingView({
  title,
  subtitle,
  description,
  perks,
  applyButtonText,
  loginButtonText,
  statusText,
  statusLinkText,
  logoSrc,
  heroSrc,
}: LandingViewProps): React.ReactElement {
  return (
    <div className="min-h-screen bg-base-100">
      {/* Navbar: logo, Login + Apply (UI Pro Max: cursor-pointer, min 44px, focus ring) */}
      <header className="sticky top-0 z-20 border-base-300 border-b bg-base-100/95 backdrop-blur-sm">
        <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6" aria-label="Main">
          <Link
            href="/"
            className={cn(
              "flex min-h-11 min-w-11 cursor-pointer items-center gap-2 rounded-md",
              transition,
              "hover:opacity-90",
              focusRing,
            )}
            aria-label="Home"
          >
            <Image src={logoSrc ?? "/logo-nav.png"} alt="" width={40} height={40} className="rounded-lg" aria-hidden />
            <span className="font-bold text-base-content text-lg leading-tight max-sm:sr-only">{title}</span>
          </Link>
          <div className="flex items-center gap-2">
            <Button
              asChild
              variant="ghost"
              size="sm"
              className={cn("min-h-11 cursor-pointer rounded-md px-4", transition, focusRing)}
            >
              <Link href="/login">{loginButtonText}</Link>
            </Button>
            <Button
              asChild
              variant="primary"
              size="sm"
              className={cn("min-h-11 cursor-pointer rounded-md px-4", transition, focusRing)}
            >
              <Link href="/apply">{applyButtonText}</Link>
            </Button>
          </div>
        </nav>
      </header>

      <main>
        {/* Hero: full-bleed image + overlay, headline, subhead, CTA */}
        <section
          className="relative flex min-h-[70vh] flex-col items-center justify-center px-4 py-20 text-center sm:min-h-[80vh] sm:px-6"
          aria-labelledby="hero-heading"
        >
          <div className="absolute inset-0">
            <Image src={heroSrc ?? "/hero-playa.webp"} alt="" fill className="object-cover" priority sizes="100vw" />
            <div className="absolute inset-0 bg-base-content/60" aria-hidden />
          </div>
          <div className="relative z-10 mx-auto max-w-3xl">
            <h1
              id="hero-heading"
              className="mb-4 font-bold text-4xl text-base-100 leading-tight drop-shadow-sm sm:text-5xl md:text-6xl"
            >
              {title}
            </h1>
            <p className="mb-8 text-base-100/95 text-lg leading-relaxed drop-shadow-sm sm:text-xl">{subtitle}</p>
            <Button
              asChild
              variant="primary"
              className={cn("min-h-11 cursor-pointer rounded-lg px-8 text-lg", transition, focusRing)}
            >
              <Link href="/apply">{applyButtonText}</Link>
            </Button>
          </div>
        </section>

        {/* Value: description + perks */}
        <section className="mx-auto max-w-4xl px-4 py-16 sm:px-6" aria-labelledby="value-heading">
          <h2 id="value-heading" className="mb-6 text-center font-bold text-3xl text-base-content">
            Why join us
          </h2>
          <p className="mx-auto mb-10 max-w-[65ch] text-center text-base-content/80 text-lg leading-[1.6]">
            {description}
          </p>
          <ul className="mx-auto grid max-w-2xl gap-4 sm:grid-cols-1">
            {perks.map((perk) => (
              <li
                key={perk}
                className="flex items-start gap-3 rounded-lg border border-base-300 bg-base-100 p-4 shadow-sm"
              >
                <span className="mt-0.5 shrink-0 text-primary" aria-hidden>
                  <Check className="size-6" strokeWidth={2.5} />
                </span>
                <span className="text-base-content/90 leading-[1.6]">{perk}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* CTA + status */}
        <section className="border-base-300 border-t bg-base-200/50 px-4 py-12 sm:px-6" aria-labelledby="cta-heading">
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="cta-heading" className="sr-only">
              Get started
            </h2>
            <Button
              asChild
              variant="primary"
              className={cn("btn-block min-h-11 cursor-pointer text-lg", transition, focusRing)}
            >
              <Link href="/apply">{applyButtonText}</Link>
            </Button>
            <p className="mt-4 text-base-content/60 text-sm leading-relaxed">
              {statusText}{" "}
              <Link
                href="/apply/status"
                className={cn("link link-primary cursor-pointer hover:underline", transition, focusRing)}
              >
                {statusLinkText}
              </Link>
            </p>
          </div>
        </section>

        {/* Footer */}
        <footer className="border-base-300 border-t px-4 py-6 sm:px-6">
          <div className="mx-auto flex max-w-6xl justify-center gap-4 text-base-content/60 text-sm">
            <Link
              href="/terms"
              className={cn("cursor-pointer hover:text-base-content hover:underline", transition, focusRing)}
            >
              Terms
            </Link>
            <span aria-hidden>·</span>
            <Link
              href="/privacy"
              className={cn("cursor-pointer hover:text-base-content hover:underline", transition, focusRing)}
            >
              Privacy
            </Link>
          </div>
        </footer>
      </main>
    </div>
  );
}
