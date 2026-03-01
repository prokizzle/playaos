"use client";

import { LANDING_BLOCK_NAMES, type LandingBlok } from "@/lib/sanity/landing";

import { LandingHeroBlok } from "./landing-hero";

interface LandingSectionsProps {
  sections: LandingBlok[];
  dashboardHref?: string | null;
}

export function LandingSections({ sections, dashboardHref }: LandingSectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case LANDING_BLOCK_NAMES.hero:
            return <LandingHeroBlok key={blok._uid} blok={blok} dashboardHref={dashboardHref} />;
          default:
            return null;
        }
      })}
    </>
  );
}
