import type { ReactNode } from "react";

import Link from "next/link";

import { PlayaHorizon } from "@/components/marketing/playa-horizon";

interface PlayaHeroCta {
  readonly label: string;
  readonly href: string;
}

export interface PlayaHeroProps {
  readonly eyebrow: string;
  readonly title: ReactNode;
  readonly subtitle: string;
  readonly primaryCta: PlayaHeroCta;
  readonly secondaryCta: PlayaHeroCta;
}

export function PlayaHero({ eyebrow, title, subtitle, primaryCta, secondaryCta }: PlayaHeroProps) {
  return (
    <section className="playa-hero playa-grain px-4 pt-28 pb-48 lg:px-8 lg:pt-36 lg:pb-60">
      <div aria-hidden="true" className="playa-hero-scrim" />
      <div className="relative z-10 mx-auto max-w-4xl text-center">
        <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">{eyebrow}</p>
        <h1 className="playa-display mt-6 font-semibold text-4xl leading-[1.05] sm:text-6xl">{title}</h1>
        <p className="mx-auto mt-6 max-w-2xl text-balance text-[var(--playa-alkali)]/85 text-lg leading-relaxed sm:text-xl">
          {subtitle}
        </p>
        <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
          <a
            href={primaryCta.href}
            className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-[color:var(--playa-glow)]/20 shadow-lg transition hover:bg-[var(--playa-glow)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
          >
            {primaryCta.label}
          </a>
          <Link
            href={secondaryCta.href}
            className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
          >
            {secondaryCta.label}
          </Link>
        </div>
      </div>
      <PlayaHorizon className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-32 w-full text-[var(--playa-night-deep)] sm:h-44" />
    </section>
  );
}
