import { logWarning } from "@/lib/errors/logger";
import { sanityFetch } from "@/lib/sanity/live";
import { EVENTS_QUERY } from "@/lib/sanity/queries";
import type { SanityEvent, Section } from "@/lib/sanity/types";

import { CtaBanner } from "./sections/cta-banner";
import { EventList } from "./sections/event-list";
import { FeatureGrid } from "./sections/feature-grid";
import { Hero } from "./sections/hero";
import { ImageGallerySection } from "./sections/image-gallery";
import { TextSectionBlock } from "./sections/text-section";

export interface SectionArtwork {
  heroBackground?: string;
  heroOverlay?: string;
  heroOverlayAlt?: string;
  ctaBackground?: string;
  ctaAccent?: string;
  ctaAccentAlt?: string;
  textAccents?: Record<string, { image: string; alt: string }>;
}

interface SectionRendererProps {
  sections: Section[];
  artwork?: SectionArtwork;
}

export async function SectionRenderer({ sections, artwork }: SectionRendererProps) {
  // EventList sections are presentational; fetch their data once here (server-side)
  // so the section component stays synchronous. React cannot render an async
  // component in the client tree, which is what caused the /join crash.
  const hasEventList = sections.some((section) => section._type === "eventList");
  const events = hasEventList ? (((await sanityFetch({ query: EVENTS_QUERY })).data as SanityEvent[]) ?? []) : [];

  return (
    <>
      {sections.map((section) => {
        switch (section._type) {
          case "hero":
            return (
              <Hero
                key={section._key}
                section={section}
                backgroundImage={artwork?.heroBackground}
                overlayImage={artwork?.heroOverlay}
                overlayAlt={artwork?.heroOverlayAlt}
              />
            );
          case "textSection":
            return (
              <TextSectionBlock
                key={section._key}
                section={section}
                accentImage={artwork?.textAccents?.[section._key]?.image}
                accentImageAlt={artwork?.textAccents?.[section._key]?.alt}
              />
            );
          case "imageGallery":
            return <ImageGallerySection key={section._key} section={section} />;
          case "featureGrid":
            return <FeatureGrid key={section._key} section={section} />;
          case "ctaBanner":
            return (
              <CtaBanner
                key={section._key}
                section={section}
                backgroundImage={artwork?.ctaBackground}
                accentImage={artwork?.ctaAccent}
                accentImageAlt={artwork?.ctaAccentAlt}
              />
            );
          case "eventList":
            return <EventList key={section._key} section={section} events={events} />;
          default: {
            logWarning(`Unknown section type: ${(section as Record<string, unknown>)._type}`, {
              action: "SectionRenderer",
              extra: { sectionKey: (section as Record<string, unknown>)._key },
            });
            return null;
          }
        }
      })}
    </>
  );
}
