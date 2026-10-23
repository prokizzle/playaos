import { logWarning } from "@/lib/errors/logger";
import { sanityFetch } from "@/lib/sanity/live";
import { HOME_PAGE_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage } from "@/lib/sanity/types";

import { MarketingSiteShell } from "../(marketing)/components/marketing-site-shell";
import type { SectionArtwork } from "../(marketing)/components/section-renderer";
import { SectionRenderer } from "../(marketing)/components/section-renderer";

const HOME_ARTWORK: SectionArtwork = {
  heroBackground: "/images/marketing/camp-cat-hero.jpg",
  heroOverlay: "/images/marketing/disco-ball-logo.webp",
  heroOverlayAlt: "Waffles & House disco ball logo",
  ctaBackground: "/images/marketing/speakers-disco.png",
  ctaAccent: "/images/marketing/disco-cat.png",
  ctaAccentAlt: "Disco cat mascot",
  textAccents: {
    text1: {
      image: "/images/marketing/playa-camp.jpg",
      alt: "Waffles & House camp on the playa",
    },
  },
};

export async function MarketingHomePage() {
  const { data: pageData } = await sanityFetch({ query: HOME_PAGE_QUERY });

  const page = pageData as MarketingPage | null;

  if (!page?.sections) {
    logWarning("Home page: no Sanity content found, rendering fallback", { action: "MarketingHomePage" });
  }

  return (
    <MarketingSiteShell>
      {page?.sections ? (
        <SectionRenderer sections={page.sections} artwork={HOME_ARTWORK} />
      ) : (
        <div className="flex min-h-[50vh] items-center justify-center">
          <p className="text-base-content/60">Home page content coming soon.</p>
        </div>
      )}
    </MarketingSiteShell>
  );
}
