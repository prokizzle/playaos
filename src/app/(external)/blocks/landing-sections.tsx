"use client";

import { LANDING_BLOCK_NAMES, type LandingBlok } from "@/lib/storyblok/landing";

import { LandingHeroBlok } from "./landing-hero";

interface LandingSectionsProps {
  sections: LandingBlok[];
}

export function LandingSections({ sections }: LandingSectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case LANDING_BLOCK_NAMES.hero:
            return <LandingHeroBlok key={blok._uid} blok={blok} />;
          default:
            return null;
        }
      })}
    </>
  );
}
