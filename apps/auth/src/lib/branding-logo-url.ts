/**
 * Allowed camp logo origins for `<img src>`. Mirrors loopback HTTPS rules used for OAuth redirects.
 */

export function sanitizeBrandingLogoUrl(url: string | null): string | null {
  if (url === null) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.username || u.password || u.hash) return null;
    if (u.protocol === "https:") return trimmed;
    if (u.protocol === "http:") {
      const host = u.hostname.toLowerCase();
      if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") return null;
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}
