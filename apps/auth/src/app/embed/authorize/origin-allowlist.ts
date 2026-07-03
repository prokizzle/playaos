/**
 * Whether a normalized origin (scheme+host, no path — from `new URL(origin).origin`) is permitted by a
 * camp key's embed-origin allowlist.
 *
 * Patterns:
 * - exact: `https://example.com`
 * - subdomain wildcard: `*.example.com` → any subdomain (suffix-boundary via the leading dot)
 * - path wildcard: `https://example.com/*` → that exact origin (origins carry no path)
 *
 * Boundary-safe: a naive string prefix on the path-wildcard branch would let `https://example.com.evil.com`
 * bypass `https://example.com/*` (PLA-806) — so path wildcards reduce to an exact origin comparison.
 */
export function isAllowedEmbedOrigin(normalizedOrigin: string, allowlist: readonly string[]): boolean {
  return allowlist.some((o) => {
    // Exact match.
    if (normalizedOrigin === o) return true;
    // Subdomain wildcard: *.example.com → any subdomain (must end with ".example.com", not the apex).
    if (o.startsWith("*.") && normalizedOrigin.endsWith(o.slice(1))) return true;
    // Path wildcard: https://example.com/* → the origin it names. Compare origins, never string-prefix.
    if (o.endsWith("/*")) {
      try {
        return new URL(o.slice(0, -1)).origin === normalizedOrigin;
      } catch {
        return false; // malformed allowlist entry
      }
    }
    return false;
  });
}
