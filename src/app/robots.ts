import type { MetadataRoute } from "next";

import { getMarketingSiteUrl } from "@/lib/marketing/app-url";

/**
 * Serves /robots.txt for crawlers. Allows all bots (including AI crawlers)
 * so the site can be cited by Google AI Overviews, ChatGPT, Perplexity, etc.
 * See docs/ai-visibility-audit.md and .claude/skills/ai-seo/.
 */
export default function robots(): MetadataRoute.Robots {
  // NEXT_PUBLIC_SITE_URL is the marketing origin; NEXT_PUBLIC_APP_URL points
  // at the platform console and would advertise the wrong host here.
  const siteUrl = getMarketingSiteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    host: siteUrl,
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
