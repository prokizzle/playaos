import { createClient, type SanityClient } from "next-sanity";

import { logError, logWarning } from "@/lib/errors/logger";

import { sanityConfig } from "./env";
import { isSanityUnauthorizedError, isTransientSanityError } from "./errors";

let _client: SanityClient | null = null;

function getClient(): SanityClient | null {
  if (!sanityConfig.projectId) {
    logWarning("Sanity projectId is not configured — returning null client", { action: "sanityGetClient" });
    return null;
  }
  if (!_client) {
    _client = createClient({
      projectId: sanityConfig.projectId,
      dataset: sanityConfig.dataset,
      apiVersion: sanityConfig.apiVersion,
      useCdn: true,
      token: sanityConfig.token,
      stega: {
        studioUrl: sanityConfig.studioUrl,
        // Vercel sets VERCEL_ENV server-side (preview | production). NEXT_PUBLIC_VERCEL_ENV is optional.
        enabled:
          process.env.NODE_ENV === "development" ||
          process.env.VERCEL_ENV === "preview" ||
          process.env.NEXT_PUBLIC_VERCEL_ENV === "preview",
      },
    });
  }
  return _client;
}

/** Exported for image URL builder */
export const client = {
  get instance() {
    return getClient();
  },
};

/**
 * Thin wrapper around client.fetch that returns { data } for consistency.
 * Returns null data when Sanity is not configured (projectId missing) or on fetch error.
 */
export async function sanityFetch<T = unknown>({
  query,
  params,
}: {
  query: string;
  params?: Record<string, unknown>;
}): Promise<{ data: T | null }> {
  const c = getClient();
  if (!c) return { data: null };
  try {
    const data = await c.fetch<T>(query, params ?? {}, {
      next: { revalidate: 60 },
    });
    return { data };
  } catch (err) {
    if (isSanityUnauthorizedError(err)) {
      logWarning("Sanity request unauthorized; returning null marketing data", {
        action: "sanityFetch",
        extra: { query, params },
      });
      return { data: null };
    }

    // Transient CDN/network failures are infrastructure, not bugs — warn (Axiom only)
    // rather than paging Sentry, while still degrading to the caller's fallback.
    if (isTransientSanityError(err)) {
      logWarning("Sanity request failed transiently; returning null marketing data", {
        action: "sanityFetch",
        extra: { query, params },
      });
      return { data: null };
    }

    logError(err, { action: "sanityFetch", extra: { query, params } });
    return { data: null };
  }
}
