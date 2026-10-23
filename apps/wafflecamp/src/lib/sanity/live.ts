import { createClient } from "next-sanity";
import { defineLive } from "next-sanity/live";

import { logError, logWarning } from "@/lib/errors/logger";

import { sanityConfig } from "./env";
import { isSanityUnauthorizedError, isTransientSanityError } from "./errors";

const getFetchLogContext = (options: unknown) => {
  if (!options || typeof options !== "object") {
    return {};
  }

  const { query, params } = options as { query?: unknown; params?: unknown };

  return {
    query,
    params,
  };
};

// When Sanity is not configured (CI builds), export no-op stubs so marketing
// page modules can be imported without crashing. The marketing layout's feature
// flag (isMarketingSiteEnabled) prevents these from ever being called at runtime.
function createLive() {
  if (!sanityConfig.projectId) {
    return {
      sanityFetch: async ({ query: _q, params: _p }: { query: string; params?: Record<string, unknown> }) =>
        ({ data: null }) as { data: unknown },
      SanityLive: () => null,
    };
  }

  const client = createClient({
    projectId: sanityConfig.projectId,
    dataset: sanityConfig.dataset,
    apiVersion: sanityConfig.apiVersion,
    useCdn: false,
    token: sanityConfig.token,
    stega: {
      studioUrl: sanityConfig.studioUrl,
    },
  });

  const live = defineLive({
    client,
    serverToken: sanityConfig.token,
  });

  const sanityFetch: typeof live.sanityFetch = async <const QueryString extends string>(
    options: Parameters<typeof live.sanityFetch<QueryString>>[0],
  ) => {
    try {
      return await live.sanityFetch<QueryString>(options);
    } catch (err) {
      const extra = getFetchLogContext(options);

      if (isSanityUnauthorizedError(err)) {
        logWarning("Sanity Live request unauthorized; returning null marketing data", {
          action: "sanityLiveFetch",
          extra,
        });
        return { data: null } as Awaited<ReturnType<typeof live.sanityFetch<QueryString>>>;
      }

      // A CDN connect timeout / dropped socket / 5xx is infrastructure, not a bug: the
      // marketing pages already render their fallbacks for null data, so degrade instead
      // of throwing the whole page into an error boundary (WAFFLES-ADMIN-9X).
      if (isTransientSanityError(err)) {
        logWarning("Sanity Live request failed transiently; returning null marketing data", {
          action: "sanityLiveFetch",
          extra,
        });
        return { data: null } as Awaited<ReturnType<typeof live.sanityFetch<QueryString>>>;
      }

      logError(err, { action: "sanityLiveFetch", extra });
      throw err;
    }
  };

  return {
    ...live,
    sanityFetch,
  };
}

const live = createLive();

export const sanityFetch = live.sanityFetch;
export const SanityLive = live.SanityLive;
