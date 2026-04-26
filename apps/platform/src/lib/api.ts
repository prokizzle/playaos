import { createClient } from "@playaos/api-client";

const apiKey = process.env.PLAYAOS_API_KEY;
if (!apiKey && process.env.NODE_ENV === "production") {
  throw new Error("PLAYAOS_API_KEY is required in production");
}

export const api = createClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000",
  apiKey: apiKey ?? "",
});
