/**
 * Site-wide settings (logo, hero image).
 * Sanity removed — falls back to static assets from config/public.
 */

import { DEFAULT_CAMP_ASSETS } from "@/config/camp";

export interface ImageProps {
  src: string;
  alt: string;
  blurDataURL?: string;
  width?: number;
  height?: number;
}

export async function getLogoProps(): Promise<ImageProps> {
  return { src: DEFAULT_CAMP_ASSETS.icon, alt: "Logo" };
}

export async function getHeroProps(): Promise<ImageProps> {
  return { src: DEFAULT_CAMP_ASSETS.campPhoto, alt: "Hero" };
}
