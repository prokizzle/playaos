import { headers } from "next/headers";

// TODO: Import from @playa-os/api-client once the package is created
// import { createApiClient } from "@playa-os/api-client";

/**
 * Create an API client with org context resolved from the subdomain.
 *
 * Usage in server components:
 *   const api = await getApi();
 *   const members = await api.members.list();
 */
export async function getApi() {
  const headerStore = await headers();
  const orgHost = headerStore.get("x-org-host") || "";

  // TODO: Replace with actual api-client once @playa-os/api-client is built
  // return createApiClient({
  //   url: process.env.NEXT_PUBLIC_API_URL!,
  //   orgHost,
  // });

  return {
    orgHost,
    baseUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000",
  };
}
