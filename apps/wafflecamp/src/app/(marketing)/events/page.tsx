import Image from "next/image";

import type { Metadata } from "next";

import { logWarning } from "@/lib/errors/logger";
import { sanityFetch } from "@/lib/sanity/live";
import { EVENTS_QUERY, PAGE_BY_SLUG_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage, SanityEvent } from "@/lib/sanity/types";

import { generatePageMetadata } from "../components/generate-page-metadata";
import type { SectionArtwork } from "../components/section-renderer";
import { SectionRenderer } from "../components/section-renderer";
import { EventList } from "../components/sections/event-list";

const EVENTS_ARTWORK: SectionArtwork = {
  heroBackground: "/images/marketing/waffolympics-hero.jpg",
  ctaBackground: "/images/marketing/acid-cat-lasers.jpg",
  textAccents: {
    text1: {
      image: "/images/marketing/waffolympics-trophy.png",
      alt: "WaffOlympics trophy",
    },
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata("events", {
    title: "Events | Waffles & House",
    description: "Upcoming events from Waffles & House.",
  });
}

export default async function EventsPage() {
  const { data } = await sanityFetch({ query: PAGE_BY_SLUG_QUERY, params: { slug: "events" } });
  const page = data as MarketingPage | null;

  if (!page) {
    logWarning("Events page: no Sanity content found, rendering fallback", { action: "EventsPage" });
    const { data: fallbackEvents } = await sanityFetch({ query: EVENTS_QUERY });
    return (
      <div className="pt-24">
        <div className="relative flex min-h-[60vh] items-center justify-center overflow-hidden bg-neutral text-neutral-content">
          <Image
            src="/images/marketing/waffolympics-hero.jpg"
            alt=""
            fill
            className="object-cover"
            priority
            sizes="100vw"
          />
          <div className="absolute inset-0 bg-black/60" />
          <div className="relative z-10 text-center">
            <h1 className="marketing-fade-up font-black text-5xl md:text-7xl">WaffOlympics</h1>
            <p className="marketing-fade-up marketing-delay-1 mt-4 text-neutral-content/80 text-xl">
              The ultimate waffle-themed competition
            </p>
          </div>
        </div>
        <EventList
          section={{ _type: "eventList", _key: "fallback", heading: "Events" }}
          events={(fallbackEvents as SanityEvent[]) ?? []}
        />
      </div>
    );
  }

  return <SectionRenderer sections={page.sections} artwork={EVENTS_ARTWORK} />;
}
