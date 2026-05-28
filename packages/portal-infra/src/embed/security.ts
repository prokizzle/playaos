/**
 * Security headers for PlayaOS embed routes.
 *
 * Embed routes (/checkout, /api/embed/v1/*) run on third-party sites inside
 * iframes or load as SDK widgets. They need a strict Content-Security-Policy
 * to prevent XSS, a narrow CORS policy, and rate limiting.
 *
 * PCI SAQ-A compliance: card data never touches PlayaOS JS — Stripe.js is
 * loaded from js.stripe.com and card forms render inside Stripe's own iframe.
 * This CSP enforces that constraint at the HTTP layer.
 *
 * Keep EMBED_CSP in sync with the duplicate in next.config.mjs.
 * The duplication exists because next.config.mjs is plain ESM and cannot
 * import TypeScript modules at build time.
 */

/** Directives for embed pages that may host Stripe or Givebutter payment forms. */
export const EMBED_CSP =
  "default-src 'none'; " +
  // 'unsafe-inline' is required for Next.js App Router: it injects inline bootstrap/hydration
  // scripts that cannot be removed without nonce support. A nonce-based CSP is the correct
  // long-term fix — it requires Next.js middleware nonce propagation (tracked in PLA-402 follow-up).
  // Givebutter widget script loads from widgets.givebutter.com; Stripe.js from js.stripe.com.
  "script-src 'self' 'unsafe-inline' https://js.stripe.com https://widgets.givebutter.com; " +
  // Stripe card iframe must be framed; Givebutter widget also uses iframes internally.
  "frame-src https://js.stripe.com https://widgets.givebutter.com; " +
  "connect-src 'self' https://api.stripe.com; " +
  // 'self' allows Next.js CSS files (/_next/static/css/*).
  // unsafe-inline is also needed: embed widgets live in shadow DOM, blocking external
  // stylesheets from reaching them. Inline styles are the only viable approach
  // without a full CSS-in-JS solution.
  "style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: https:; " +
  "font-src 'self' data:; " +
  "form-action 'self' https://js.stripe.com; " +
  // frame-ancestors * is the modern replacement for X-Frame-Options ALLOWALL (which is
  // not a valid value — only DENY and SAMEORIGIN exist). Embed pages are designed to be
  // iframed on third-party sites, so we allow any origin to frame them.
  "frame-ancestors *;";

/**
 * Headers applied to all embed API routes (/api/embed/v1/*).
 *
 * Public endpoints (config, tiers, directory, form schema) use CORS *
 * because they serve unauthenticated embeds on any third-party domain.
 * Authenticated embed endpoints must validate the embed JWT instead.
 */
export const EMBED_API_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Camp-Key",
  "Access-Control-Max-Age": "86400",
};

/**
 * Return CORS + security headers for a public embed API response.
 * Callers may override individual headers after calling this.
 */
export function embedApiHeaders(): Record<string, string> {
  return {
    ...EMBED_API_CORS_HEADERS,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}

/**
 * CORS + security headers for the admin embed write API (PLA-489). Identical to
 * {@link embedApiHeaders} but advertises PATCH in Access-Control-Allow-Methods
 * so cross-origin admin-dashboard PATCH requests pass browser preflight. The
 * public (GET/POST) embed routes keep the narrower method set.
 */
export function embedAdminApiHeaders(): Record<string, string> {
  return {
    ...embedApiHeaders(),
    "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
  };
}

/**
 * Return CSP + security headers for an embed page response.
 * Applied via next.config.mjs for the /checkout route; also available
 * for inline use in route handlers.
 *
 * X-Frame-Options is intentionally omitted — only DENY and SAMEORIGIN are
 * valid values. Framing permissions are expressed via `frame-ancestors *` in
 * the CSP instead, which is the correct modern approach.
 */
export function embedPageHeaders(): Record<string, string> {
  return {
    "Content-Security-Policy": EMBED_CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
}
