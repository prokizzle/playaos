import { createApiClient } from "@playa-os/api-client";

export const api = createApiClient({
  url: process.env.NEXT_PUBLIC_API_URL ?? "",
});
