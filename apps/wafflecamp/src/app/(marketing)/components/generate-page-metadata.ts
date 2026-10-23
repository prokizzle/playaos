import type { Metadata } from "next";

import { urlFor } from "@/lib/sanity/image";
import { sanityFetch } from "@/lib/sanity/live";
import { PAGE_BY_SLUG_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage } from "@/lib/sanity/types";

/**
 * Shared metadata generator for Sanity-backed marketing pages.
 * Falls back to provided defaults when Sanity content is unavailable.
 */
export async function generatePageMetadata(
  slug: string,
  defaults: { title: string; description: string },
): Promise<Metadata> {
  const { data } = await sanityFetch({ query: PAGE_BY_SLUG_QUERY, params: { slug } });
  const page = data as MarketingPage | null;

  return {
    title: page?.seo?.metaTitle ?? defaults.title,
    description: page?.seo?.metaDescription ?? defaults.description,
    openGraph: page?.seo?.ogImage
      ? { images: [{ url: urlFor(page.seo.ogImage).width(1200).height(630).url() }] }
      : undefined,
  };
}
