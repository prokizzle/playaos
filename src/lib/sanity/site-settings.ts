/**
 * Fetches site-wide settings (logo, hero image) from Sanity.
 * Falls back to static assets when Sanity is unconfigured or has no data.
 */

import { unstable_cache } from "next/cache";

import { logError } from "@/lib/errors/logger";

import { getClient, isSanityConfigured } from "./client";
import { urlFor } from "./image";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface SanityImageField {
  asset?: {
    _ref?: string;
    url?: string;
    metadata?: {
      dimensions?: { width: number; height: number };
      lqip?: string;
    };
  };
  alt?: string;
  hotspot?: { x: number; y: number; width: number; height: number };
  crop?: { top: number; bottom: number; left: number; right: number };
}

interface SiteSettingsDoc {
  logo?: SanityImageField;
  heroImage?: SanityImageField;
}

export interface ImageProps {
  src: string;
  alt: string;
  blurDataURL?: string;
  width?: number;
  height?: number;
}

// ---------------------------------------------------------------------------
// GROQ
// ---------------------------------------------------------------------------

const SITE_SETTINGS_QUERY = `*[_type == "siteSettings"][0]{
  logo {
    asset-> { url, metadata { dimensions, lqip } },
    alt,
    hotspot,
    crop
  },
  heroImage {
    asset-> { url, metadata { dimensions, lqip } },
    alt,
    hotspot,
    crop
  }
}`;

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

async function fetchSiteSettings(): Promise<SiteSettingsDoc | null> {
  if (!isSanityConfigured()) return null;
  try {
    const client = getClient(false);
    return await client.fetch<SiteSettingsDoc | null>(SITE_SETTINGS_QUERY);
  } catch (err) {
    logError(err, { action: "fetchSiteSettings", extra: { source: "sanity" } });
    return null;
  }
}

const getCachedSiteSettings = unstable_cache(fetchSiteSettings, ["sanity", "siteSettings"], { revalidate: 3600 });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function imagePropsFromField(
  field: SanityImageField | undefined,
  fallbackSrc: string,
  fallbackAlt: string,
): ImageProps {
  if (!field?.asset?._ref && !field?.asset?.url) {
    return { src: fallbackSrc, alt: fallbackAlt };
  }

  const src = field.asset._ref ? urlFor(field).url() : (field.asset.url ?? fallbackSrc);
  const alt = field.alt || fallbackAlt;
  const blurDataURL = field.asset.metadata?.lqip;
  const width = field.asset.metadata?.dimensions?.width;
  const height = field.asset.metadata?.dimensions?.height;

  return {
    src,
    alt,
    ...(blurDataURL ? { blurDataURL } : {}),
    ...(width ? { width } : {}),
    ...(height ? { height } : {}),
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function getLogoProps(): Promise<ImageProps> {
  const settings = await getCachedSiteSettings();
  return imagePropsFromField(settings?.logo, "/logo-nav.png", "Logo");
}

export async function getHeroProps(): Promise<ImageProps> {
  const settings = await getCachedSiteSettings();
  return imagePropsFromField(settings?.heroImage, "/hero-playa.webp", "Hero");
}
