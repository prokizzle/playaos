/**
 * OAuth 2 redirect_uri MUST match registration (RFC 6749 §3.1.2). Prefix /
 * substring checks are bypassable (`https://allowed.com.evil`, userinfo tricks,
 * etc.) — compare parsed HTTPS URLs with strict equivalence.
 */

function comparableRedirect(uri: string): string | null {
  try {
    const u = new URL(uri.trim());
    if (u.username || u.password) return null;
    if (u.hash) return null;
    if (u.protocol === "https:") {
      return `${u.origin}${u.pathname}${u.search}`;
    }
    if (u.protocol === "http:") {
      const host = u.hostname.toLowerCase();
      if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1") return null;
      return `${u.origin}${u.pathname}${u.search}`;
    }
    return null;
  } catch {
    return null;
  }
}

/** True when both URIs canonicalize to the same redirect target. */
export function redirectUrisEqual(a: string, b: string): boolean {
  const left = comparableRedirect(a);
  const right = comparableRedirect(b);
  return left !== null && right !== null && left === right;
}

export function isRegisteredRedirectUri(requestedRedirect: string, registeredUris: readonly string[]): boolean {
  const requested = comparableRedirect(requestedRedirect);
  if (!requested) return false;
  for (const allowed of registeredUris) {
    const reg = comparableRedirect(allowed);
    if (reg !== null && reg === requested) return true;
  }
  return false;
}

/**
 * Trim, validate, and canonicalize an OAuth redirect_uri. Returns the
 * canonical form (origin + pathname + search) — same shape produced by
 * `comparableRedirect` and used by `isRegisteredRedirectUri`. Null if
 * malformed.
 *
 * Returning the canonical form (not the trimmed input) keeps the stored
 * `exchange_codes.return_to` byte-equal to what the redeem step compares
 * against. Otherwise a hostname-case difference or trailing-slash quirk
 * could pass the allowlist check at issuance but fail on redemption.
 */
export function normalizeOAuthReturnTo(returnTo: string): string | null {
  if (!returnTo.trim()) return null;
  return comparableRedirect(returnTo);
}
