import type { MetadataRoute } from "next";

/**
 * Serves /robots.txt for crawlers. Allows all bots (including AI crawlers)
 * so the site can be cited by Google AI Overviews, ChatGPT, Perplexity, etc.
 * See docs/ai-visibility-audit.md and .claude/skills/ai-seo/.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
    },
    host: process.env.NEXT_PUBLIC_APP_URL || "https://playaos.app",
  };
}
