import { parseError } from "./error.js";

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

export interface PublicMarketplaceClient {
  /**
   * Create a listing as the signed-in account. Throws a plain `Error` when there
   * is no token (signed out), or `ApiClientError` on a non-2xx response.
   */
  createListing(input: NewListingInput, signal?: AbortSignal): Promise<{ id: string }>;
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

  return {
    createListing: (input, signal) => authedPost("/listings", input, signal),
  };
}
