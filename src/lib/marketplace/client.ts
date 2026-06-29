"use client";

import { createPublicMarketplaceClient, MAX_IMAGE_POSITION, type PublicMarketplaceClient } from "@playaos/api-client";

import type { createMarketplaceSupabaseClient } from "./supabase-browser";

type MarketplaceSupabase = ReturnType<typeof createMarketplaceSupabaseClient>;

/**
 * Upload images to a listing in order (positions 1..n). For each: request a
 * signed upload URL, PUT the file bytes to Supabase Storage, then attach the
 * stored path. The PUT (browser File → storage) lives here, not in the
 * surface-agnostic DDD client.
 *
 * Best-effort by design: the listing is the primary artifact and is already
 * created by the time this runs, so a per-image failure is collected (not
 * thrown). Throwing would make the caller resubmit, which — since the listing
 * exists and earlier images are already attached at their positions — would
 * duplicate the listing or hit the unique (listing_id, position) constraint.
 * Returns the names of files that failed so the caller can signal a partial upload.
 */
export async function uploadListingImages(
  client: PublicMarketplaceClient,
  listingId: string,
  files: readonly File[],
): Promise<{ failed: string[] }> {
  const failed: string[] = [];
  // Position increments only on a successful attach so slots stay contiguous
  // (1..n) even when some uploads fail — no gaps from skipped files.
  let position = 1;
  // Never exceed the API's image-position cap, even if a caller passes more.
  for (const file of files.slice(0, MAX_IMAGE_POSITION)) {
    try {
      const { uploadUrl, storagePath } = await client.getImageUploadUrl(listingId);
      const put = await fetch(uploadUrl, {
        method: "PUT",
        body: file,
        // Some files report an empty type — fall back to a generic binary type.
        headers: { "Content-Type": file.type || "application/octet-stream" },
      });
      if (!put.ok) throw new Error(`${put.status} ${put.statusText}`);
      await client.attachImage(listingId, { storagePath, position });
      position++;
    } catch {
      failed.push(file.name);
    }
  }
  return { failed };
}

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
