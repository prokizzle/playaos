"use client";

import { createPublicMarketplaceClient } from "@playaos/api-client";

import type { createMarketplaceSupabaseClient } from "./supabase-browser";

type MarketplaceSupabase = ReturnType<typeof createMarketplaceSupabaseClient>;

/**
 * Build the public marketplace API client wired to a browser Supabase session.
 * The DDD client (in @playaos/api-client) stays surface-agnostic; here we inject
 * the token provider that reads the current session's access token. The Supabase
 * client is passed in so callers reuse a single instance (not one per call).
 */
export function getMarketplaceClient(supabase: MarketplaceSupabase) {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) {
    // Defaulting to "" would send writes to the marketing origin, not the API.
    throw new Error("NEXT_PUBLIC_API_URL is required to post to the marketplace");
  }
  return createPublicMarketplaceClient({
    baseUrl,
    getToken: async () => {
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
    },
  });
}

/**
 * Sign-in URL on the canonical auth app (its /login route). No `return_to`: the
 * neutral flow only accepts path-only values scoped to app.{BASE_DOMAIN}
 * (sanitizeSessionRelativePath rejects absolute URLs), so it cannot return to
 * the marketing apex. The session cookie is shared on .{BASE_DOMAIN}, so after
 * signing in the user returns to /marketplace/new and the page sees the session.
 * (Seamless apex auto-return would need auth-app support — tracked as a follow-up.)
 */
export function marketplaceSignInUrl(): string {
  const baseDomain = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";
  const proto = baseDomain.includes("localhost") ? "http" : "https";
  return `${proto}://auth.${baseDomain}/login`;
}
