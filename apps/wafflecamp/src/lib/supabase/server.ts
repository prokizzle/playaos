import { cookies } from "next/headers";

import { createServerClient } from "@supabase/ssr";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database";

import type { SupabaseCacheHeaders } from "./cache-headers";
import { getSupabasePublishableKey, getSupabaseServiceRoleKey, getSupabaseUrl } from "./env";
import { withFetchTimeout } from "./fetch-timeout";

// Cookie-based client MUST use the same URL the browser sees (NEXT_PUBLIC_SUPABASE_URL)
// so that cookie names match. In Docker, SUPABASE_URL points to an internal hostname
// (e.g., supabase_kong_waffles-admin:8000) which produces different cookie prefixes.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || getSupabaseUrl();
const supabaseAnonKey = getSupabasePublishableKey();

// In Docker, server-side fetches to the public HTTPS URL hit Caddy's self-signed cert.
// Rewrite those requests to the internal HTTP endpoint to bypass TLS entirely.
const internalUrl = process.env.SUPABASE_URL;
const needsRewrite = internalUrl && supabaseUrl !== internalUrl;
const customFetch: typeof globalThis.fetch | undefined = needsRewrite
  ? (input, init) => {
      if (typeof input === "string") {
        return globalThis.fetch(input.replace(supabaseUrl, internalUrl), init);
      }
      if (input instanceof URL) {
        return globalThis.fetch(input.toString().replace(supabaseUrl, internalUrl), init);
      }
      // input is a Request — preserve headers, method, body by creating a new Request with rewritten URL
      const rewrittenUrl = input.url.replace(supabaseUrl, internalUrl);
      return globalThis.fetch(new Request(rewrittenUrl, input), init);
    }
  : undefined;

interface ServerClientOptions {
  /**
   * Receives the cache headers `@supabase/ssr` hands `setAll` (playa-0i3qp.11.92).
   * A Route Handler that builds its own response passes one and applies it to that
   * response; pages and Server Actions leave it out.
   */
  cacheHeaders?: SupabaseCacheHeaders;
}

export async function createClient(options: ServerClientOptions = {}) {
  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    global: { fetch: withFetchTimeout(customFetch) },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet, headers) {
        options.cacheHeaders?.record(headers);
        try {
          for (const { name, value, options: cookieOptions } of cookiesToSet) {
            cookieStore.set(name, value, cookieOptions);
          }
        } catch {
          // Called from Server Component
        }
      },
    },
  });
}

interface ServiceClientOptions {
  /**
   * Abort each request after this many ms. Off by default: cron jobs, bulk
   * imports and storage uploads legitimately run long. Pass it on
   * visitor-facing request paths so a starved database fails fast.
   */
  timeoutMs?: number;
}

/**
 * Creates a Supabase client with service role privileges.
 * This bypasses RLS and should only be used in trusted server contexts.
 */
export function createServiceClient({ timeoutMs }: ServiceClientOptions = {}) {
  const serviceUrl = getSupabaseUrl();
  const serviceRoleKey = getSupabaseServiceRoleKey();

  if (!serviceUrl) throw new Error("SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL is required");
  if (!serviceRoleKey) throw new Error("SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY is required");

  if (timeoutMs === undefined) return createSupabaseClient<Database>(serviceUrl, serviceRoleKey);

  return createSupabaseClient<Database>(serviceUrl, serviceRoleKey, {
    global: { fetch: withFetchTimeout(globalThis.fetch, timeoutMs) },
  });
}
