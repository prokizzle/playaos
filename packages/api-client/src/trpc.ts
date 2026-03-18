import { createTRPCClient, httpBatchLink } from "@trpc/client";
import superjson from "superjson";

import type { AppRouter } from "../../../services/api/src/trpc/router";

export type { AppRouter };

export function createApiClient(opts: { url: string; token?: string; orgHost?: string }) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: `${opts.url}/trpc`,
        transformer: superjson,
        headers() {
          const headers: Record<string, string> = {};
          if (opts.token) {
            headers.Authorization = `Bearer ${opts.token}`;
          }
          if (opts.orgHost) {
            headers["x-org-host"] = opts.orgHost;
          }
          return headers;
        },
      }),
    ],
  });
}

export type ApiClient = ReturnType<typeof createApiClient>;
