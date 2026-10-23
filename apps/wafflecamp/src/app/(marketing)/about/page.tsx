import type { Metadata } from "next";

import { logWarning } from "@/lib/errors/logger";
import { sanityFetch } from "@/lib/sanity/live";
import { PAGE_BY_SLUG_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage } from "@/lib/sanity/types";

import { generatePageMetadata } from "../components/generate-page-metadata";
import type { SectionArtwork } from "../components/section-renderer";
import { SectionRenderer } from "../components/section-renderer";

const ABOUT_ARTWORK: SectionArtwork = {
  heroBackground: "/images/marketing/waffle-house-building.jpg",
  heroOverlay: "/images/marketing/disco-ball-logo.webp",
  heroOverlayAlt: "Waffles & House disco ball logo",
  ctaAccent: "/images/marketing/fancy-cat.png",
  ctaAccentAlt: "Fancy cat mascot",
  textAccents: {
    text1: {
      image: "/images/marketing/heart-cat.jpg",
      alt: "Cat with heart-shaped waffle",
    },
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata("about", {
    title: "About | Waffles & House",
    description: "Learn about Waffles & House, a Burning Man theme camp.",
  });
}

export default async function AboutPage() {
  const { data } = await sanityFetch({ query: PAGE_BY_SLUG_QUERY, params: { slug: "about" } });
  const page = data as MarketingPage | null;

  if (!page) {
    logWarning("About page: no Sanity content found, rendering fallback", { action: "AboutPage" });
    return (
      <div className="flex min-h-[50vh] items-center justify-center pt-24">
        <p className="text-base-content/60">About page content coming soon.</p>
      </div>
    );
  }

  return <SectionRenderer sections={page.sections} artwork={ABOUT_ARTWORK} />;
}
