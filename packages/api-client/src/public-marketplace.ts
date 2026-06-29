import { parseError } from "./error.js";

/** A listing holds at most this many images (matches the DB's position 1–6 check). */
export const MAX_IMAGE_POSITION = 6;

/**
 * Typed client for the anonymous gift-layer marketplace API (`/api/public/marketplace/*`).
 *
 * Unlike `PlayaOSClient` (api-key auth for `/api/v1`), this surface authenticates
 * writes with a Supabase **Bearer JWT** belonging to a public `global_accounts`
 * user. The token is supplied by an injected `getToken` provider so the same
 * client works from any consumer (the marketing UI supplies the browser
 * Supabase session token; a future surface could supply its own). Keeps the
 * public API as the single write contract — the UI is just another consumer.
 */
export interface PublicMarketplaceClientOptions {
  /** API base, e.g. `https://api.playaos.app`. */
  baseUrl: string;
  /** Supplies the Supabase access token (Bearer) for authenticated calls; null/undefined when signed out. */
  getToken: () => Promise<string | null | undefined> | string | null | undefined;
}

export interface NewListingInput {
  category: string;
  subcategory?: string;
  title: string;
  body: string;
  price?: number;
  location?: string;
  replyEmail: string;
}

export interface ImageUploadTarget {
  /** Supabase signed upload URL — PUT the file bytes here. */
  uploadUrl: string;
  /** Storage path to pass back to `attachImage` once the PUT succeeds. */
  storagePath: string;
}

/** Moderation flag reasons accepted by the API (mirrors the DB enum). */
export type MarketplaceFlagReason = "spam" | "prohibited" | "other";

export interface ListingImage {
  /** Short-lived signed download URL for the image. */
  url: string;
  /** 1-based display order. */
  position: number;
}

export interface PublicMarketplaceClient {
  /**
   * Create a listing as the signed-in account. Throws a plain `Error` when there
   * is no token (signed out), or `ApiClientError` on a non-2xx response.
   */
  createListing(input: NewListingInput, signal?: AbortSignal): Promise<{ id: string }>;
  /** Request a signed upload URL for an image on a listing the caller owns. */
  getImageUploadUrl(listingId: string, signal?: AbortSignal): Promise<ImageUploadTarget>;
  /** Attach an already-uploaded image (by storage path) to a listing at a 1–6 position. */
  attachImage(
    listingId: string,
    input: { storagePath: string; position: number },
    signal?: AbortSignal,
  ): Promise<{ id: string }>;
  /** Anonymous: list an active listing's images as short-lived signed URLs (for public display). */
  listListingImages(listingId: string, signal?: AbortSignal): Promise<{ images: ListingImage[] }>;
  /** Anonymous: batch-fetch first-image signed thumbnail URLs (listingId -> url) for browse cards. */
  listThumbnails(listingIds: string[], signal?: AbortSignal): Promise<{ thumbnails: Record<string, string> }>;
  /** Flag a listing for moderation (signed-in). Idempotent per (listing, user). */
  flagListing(listingId: string, reason: MarketplaceFlagReason, signal?: AbortSignal): Promise<{ ok: boolean }>;
  /** Contact a listing's owner (signed-in); records the reply + queues a notification email. */
  replyToListing(listingId: string, message: string | undefined, signal?: AbortSignal): Promise<{ ok: boolean }>;
}

export function createPublicMarketplaceClient(opts: PublicMarketplaceClientOptions): PublicMarketplaceClient {
  const base = opts.baseUrl.replace(/\/+$/, "");
  if (!base) {
    // An empty base would issue relative requests to the caller's own origin.
    throw new Error("createPublicMarketplaceClient: baseUrl is required");
  }

  async function authedPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
    const token = await opts.getToken();
    if (!token) throw new Error("Not signed in");
    const res = await fetch(`${base}/api/public/marketplace${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw await parseError(res);
    return res.json() as Promise<T>;
  }

  async function publicGet<T>(path: string, signal?: AbortSignal): Promise<T> {
    // no-store: responses carry short-lived signed URLs — never let the framework
    // (e.g. Next's fetch cache) memoize them and serve expired URLs. `cache` is a
    // valid fetch option at runtime but absent from @types/node's RequestInit,
    // so the init is typed with an intersection.
    const init: RequestInit & { cache: "no-store" } = { signal, cache: "no-store" };
    const res = await fetch(`${base}/api/public/marketplace${path}`, init);
    if (!res.ok) throw await parseError(res);
    return res.json() as Promise<T>;
  }

  const seg = (listingId: string) => `/listings/${encodeURIComponent(listingId)}`;

  return {
    createListing: (input, signal) => authedPost("/listings", input, signal),
    getImageUploadUrl: (listingId, signal) => authedPost(`${seg(listingId)}/image-upload-url`, {}, signal),
    attachImage: (listingId, input, signal) => {
      // Fail fast on a misuse the API would otherwise reject with a vague 400.
      if (!Number.isInteger(input.position) || input.position < 1 || input.position > MAX_IMAGE_POSITION) {
        return Promise.reject(new Error(`attachImage: position must be 1–${MAX_IMAGE_POSITION}`));
      }
      return authedPost(`${seg(listingId)}/images`, input, signal);
    },
    listListingImages: (listingId, signal) => publicGet(`${seg(listingId)}/images`, signal),
    listThumbnails: (listingIds, signal) =>
      publicGet(`/thumbnails?ids=${encodeURIComponent(listingIds.join(","))}`, signal),
    flagListing: (listingId, reason, signal) => authedPost(`${seg(listingId)}/flag`, { reason }, signal),
    replyToListing: (listingId, message, signal) => authedPost(`${seg(listingId)}/reply`, { message }, signal),
  };
}
