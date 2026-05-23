import { createHash } from "node:crypto";

/**
 * Generate a Gravatar URL for an email address.
 * Falls back to "identicon" (geometric pattern) if no Gravatar exists.
 *
 * @param email - User's email address
 * @param size - Image size in pixels (default: 80)
 * @param defaultImage - Default image type if no Gravatar exists (default: "identicon")
 * @returns Gravatar URL
 */
export function getGravatarUrl(
  email: string | null | undefined,
  size = 80,
  defaultImage: "404" | "mp" | "identicon" | "monsterid" | "wavatar" | "retro" | "robohash" | "blank" = "identicon",
): string | null {
  if (!email) return null;

  const hash = createHash("md5").update(email.toLowerCase().trim()).digest("hex");

  return `https://www.gravatar.com/avatar/${hash}?s=${size}&d=${defaultImage}`;
}
