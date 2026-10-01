import { cache } from "react";

import { resolveOrgFromHost } from "@playa-os/portal-auth";
import { SUPABASE_REQUEST_TIMEOUT_MS, withTimeout } from "@playa-os/shared/supabase-timeout";

/**
 * Request-cached, time-bounded org resolution (PLA-1243).
 *
 * The cache dedupes the lookup between the root layout's metadata and a page
 * (so a route that needs the org does not query it twice); the timeout bounds
 * it so a stalled Supabase pooler fails fast instead of hanging the request
 * until Vercel's 60s function limit. Callers catch the rejection and render a
 * fallback — the rejected promise is memoized for the rest of the request.
 */
export const getOrgForHost = cache((host: string) =>
  withTimeout(resolveOrgFromHost(host), SUPABASE_REQUEST_TIMEOUT_MS),
);
