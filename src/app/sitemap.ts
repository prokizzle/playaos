import type { MetadataRoute } from "next";

import { listPosts } from "@/lib/blog/posts";
import { getMarketingSiteUrl } from "@/lib/marketing/app-url";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // The marketing site's canonical origin. NEXT_PUBLIC_APP_URL points at the
  // platform console (app.playaos.app) on this project, so it must not be the
  // sitemap base — that produced URLs for a different (auth-walled) app.
  const siteUrl = getMarketingSiteUrl();
  const posts = await listPosts();

  return [
    { url: siteUrl, changeFrequency: "weekly", priority: 1.0 },
    { url: `${siteUrl}/features`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${siteUrl}/faq`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/ai`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${siteUrl}/developers`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${siteUrl}/agents`, changeFrequency: "monthly", priority: 0.9 },
    { url: `${siteUrl}/pricing`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/packing`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${siteUrl}/marketplace`, changeFrequency: "daily", priority: 0.7 },
    { url: `${siteUrl}/events`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/art`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/directory`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${siteUrl}/support`, changeFrequency: "monthly", priority: 0.3 },
    { url: `${siteUrl}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${siteUrl}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${siteUrl}/blog`, changeFrequency: "weekly", priority: 0.6 },
    ...posts.map((post) => ({
      url: `${siteUrl}/blog/${post.slug}`,
      lastModified: `${post.date}T00:00:00Z`,
      changeFrequency: "yearly" as const,
      priority: 0.5,
    })),
  ];
}
