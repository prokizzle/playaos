/**
 * Site-wide settings (logo, hero image).
 * Accepts optional org branding, falls back to static assets from config/camp.
 */

import { DEFAULT_CAMP_ASSETS } from "@playa-os/portal-data/config/camp";

export interface ImageProps {
  src: string;
  alt: string;
  blurDataURL?: string;
  width?: number;
  height?: number;
}

export interface OrgBranding {
  logoUrl?: string | null;
  heroUrl?: string | null;
  name?: string;
}

/**
 * Allowed remote image hosts for next/image. Must match next.config.mjs remotePatterns.
 * Relative paths (starting with /) are always allowed (same-origin).
 */
const ALLOWED_IMAGE_HOSTS = ["www.gravatar.com"];
// `.supabase.co` covers the Supabase Storage public URL host
// (e.g. {project}.supabase.co) where uploaded branding images live.
// Only `*.supabase.co` is configured in next.config.mjs remotePatterns.
const ALLOWED_IMAGE_SUFFIXES = [".public.blob.vercel-storage.com", ".supabase.co"];

function isAllowedImageSrc(url: string | null | undefined): url is string {
  if (!url) return false;
  if (url.startsWith("/")) return true;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (ALLOWED_IMAGE_HOSTS.includes(hostname)) return true;
    return ALLOWED_IMAGE_SUFFIXES.some((suffix) => hostname.endsWith(suffix));
  } catch {
    return false;
  }
}

export function getLogoProps(org?: OrgBranding): ImageProps {
  return {
    src: isAllowedImageSrc(org?.logoUrl) ? org.logoUrl : DEFAULT_CAMP_ASSETS.icon,
    alt: org?.name ? `${org.name} logo` : "Logo",
  };
}

export function getHeroProps(org?: OrgBranding): ImageProps {
  return {
    src: isAllowedImageSrc(org?.heroUrl) ? org.heroUrl : DEFAULT_CAMP_ASSETS.campPhoto,
    alt: org?.name ? `${org.name} hero` : "Hero",
  };
}
