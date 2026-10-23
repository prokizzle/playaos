import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

export function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-court/15 bg-linen/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <Link href="/" className="group flex items-center gap-2.5 sm:gap-3 min-w-0">
          <Image
            src="/logo.webp"
            alt="Black Rock City Pickleball Club"
            width={56}
            height={56}
            priority
            className="h-10 w-10 flex-none sm:h-14 sm:w-14"
          />
          <div className="flex min-w-0 flex-col leading-[0.95]">
            <span className="font-display text-base sm:text-2xl uppercase tracking-tight text-court-dark truncate">
              Black Rock City
            </span>
            <span className="mt-1 font-display text-sm sm:text-xl uppercase tracking-[0.05em] text-court-dark/85 truncate">
              Pickleball Club
            </span>
          </div>
        </Link>
        <nav className="hidden items-center gap-7 text-sm font-medium text-court-dark md:flex">
          <Link
            href="/#camp"
            className="hover:text-court transition-colors duration-200"
          >
            Camp
          </Link>
          <Link
            href="/#story"
            className="hover:text-court transition-colors duration-200"
          >
            Who we are
          </Link>
          <Link
            href="/investment"
            className="hover:text-court transition-colors duration-200"
          >
            Investment
          </Link>
        </nav>
        <Link
          href="/#apply"
          className="cursor-pointer inline-flex items-center justify-center rounded-md bg-sunset px-4 py-2 text-sm font-semibold text-cream hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sunset focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
        >
          Apply
        </Link>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-court/15 bg-linen-deep/40 py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 text-sm text-dust sm:flex-row sm:items-center sm:px-8">
        <div className="flex items-center gap-2.5">
          <Image
            src="/logo.webp"
            alt="Black Rock City Pickleball Club"
            width={40}
            height={40}
            className="h-10 w-10"
          />
          <div className="flex flex-col leading-[0.95]">
            <span className="font-display text-base uppercase tracking-tight text-court-dark">
              Black Rock City
            </span>
            <span className="mt-1 font-display text-sm uppercase tracking-[0.05em] text-court-dark/85">
              Pickleball Club
            </span>
            <span className="mt-2 text-xs text-dust leading-tight">
              A project of Open Play Foundation
            </span>
          </div>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <p>Black Rock City, NV · Not affiliated with Burning Man Project.</p>
          <nav
            aria-label="Legal"
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <Link
              href="/privacy"
              className="hover:text-court transition-colors duration-200"
            >
              Privacy
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              href="/terms"
              className="hover:text-court transition-colors duration-200"
            >
              Terms
            </Link>
            <span aria-hidden="true">·</span>
            <Link
              href="/disclaimer"
              className="hover:text-court transition-colors duration-200"
            >
              Disclaimer
            </Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

export function SectionEyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-sunset">
      <span className="h-px w-6 bg-sunset/70" />
      {children}
    </p>
  );
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wider text-dust">
        {label}
      </dt>
      <dd className="mt-1 font-display text-3xl text-court-dark sm:text-4xl">
        {value}
      </dd>
    </div>
  );
}


export function CourtMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="7" width="26" height="18" rx="1.5" />
      <line x1="16" y1="7" x2="16" y2="25" />
      <line x1="3" y1="12" x2="29" y2="12" />
      <line x1="3" y1="20" x2="29" y2="20" />
    </svg>
  );
}

export function ArrowRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <line x1="5" y1="12" x2="19" y2="12" />
      <polyline points="13 6 19 12 13 18" />
    </svg>
  );
}

export function Check({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}
