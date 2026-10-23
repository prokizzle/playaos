// lib/playaos/redirect-safe.ts
// Shared validator for the ?next= / ?return_to= patterns used by the admin
// portal redirect flow. Rejects anything that could escape this origin.
//
// Accepts: paths that start with a single '/' and have no scheme.
// Rejects: absolute URLs (https://evil), protocol-relative (//evil),
//   backslash-prefixed (/\evil — some clients normalize \ to /), empty.

export function safeNext(raw: string | null | undefined, fallback = "/admin"): string {
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  // Must start with exactly one forward slash and no backslash quirk.
  if (raw[0] !== "/") return fallback;
  if (raw.startsWith("//")) return fallback;
  if (raw.startsWith("/\\")) return fallback;
  // Reject anything that looks like a scheme even if URL-decoded.
  // (Belt + braces — a string starting with "/" can't contain "://" at index 0
  // anyway, but a malicious value like "/%2f/evil" decodes weirdly downstream.)
  try {
    // Resolve against a dummy origin and confirm we stayed on it.
    const probe = new URL(raw, "https://example.local");
    if (probe.origin !== "https://example.local") return fallback;
    return probe.pathname + probe.search + probe.hash;
  } catch {
    return fallback;
  }
}
