import type { ReactNode } from "react";

import { Bricolage_Grotesque } from "next/font/google";

import type { Metadata } from "next";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getMarketingSiteUrl } from "@/lib/marketing/app-url";

import "./marketing.css";

// Display face for the marketing site only — scoped here so it never enters
// the shared font registry / in-app font picker.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-bricolage",
});

const SITE_URL = getMarketingSiteUrl();

// Resolve relative social/OG images (and the generated `opengraph-image` route)
// against the marketing origin rather than the build host (`localhost`). Scoped to
// the marketing layout so it never affects the portal/platform apps.
export const metadata: Metadata = { metadataBase: new URL(SITE_URL) };

// Organization + WebSite JSON-LD for entity recognition by search and answer
// engines (see docs/ai-visibility-audit.md). Rendered once for every
// marketing page.
const SITE_JSONLD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: "PlayaOS",
      url: SITE_URL,
      logo: `${SITE_URL}/icon-512.png`,
      description:
        "PlayaOS is open-source camp management software for Burning Man theme camps, with a hosted camp portal, roster, applications, dues, shelters, shifts, and kitchen operations. It also offers free playa tools for burners, AI assistant access over MCP, and developer tools for custom camp portals.",
      sameAs: ["https://github.com/prokizzle/playaos-ai-toolkit", "https://playaos.app/docs"],
    },
    {
      "@type": "WebSite",
      name: "PlayaOS",
      url: SITE_URL,
    },
  ],
};

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className={`${bricolage.variable} playa flex min-h-screen flex-col`}>
      <script
        type="application/ld+json"
        // biome-ignore lint/security/noDangerouslySetInnerHtml: static JSON-LD built from local constants
        dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSONLD) }}
      />
      <MarketingHeader />
      <main className="flex-1">{children}</main>
      <MarketingFooter />
    </div>
  );
}
