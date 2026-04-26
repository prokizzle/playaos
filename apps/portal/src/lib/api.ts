import { headers } from "next/headers";

import { createClient } from "@playaos/api-client";

/**
 * Create an API client scoped to the current request's org host.
 * The x-org-host header is set by middleware from the subdomain.
 */
export async function getApi() {
  const headerStore = await headers();
  const orgHost = headerStore.get("x-org-host") ?? "";
  const baseUrl = orgHost ? `https://${orgHost}` : (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000");

  const apiKey = process.env.PLAYAOS_API_KEY;
  if (!apiKey && process.env.NODE_ENV === "production") {
    throw new Error("PLAYAOS_API_KEY is required in production");
  }

  return createClient({ baseUrl, apiKey: apiKey ?? "" });
}
