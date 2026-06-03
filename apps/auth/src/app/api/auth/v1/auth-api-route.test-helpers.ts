import type { ClientLookupResult } from "../../../../lib/oauth-client";

export const PUBLIC_OAUTH_CLIENT: Extract<ClientLookupResult, { ok: true }> = {
  ok: true,
  clientId: "canonical-public-client",
  type: "public",
  orgId: "org-1",
  redirectUris: ["https://camp.example.com/cb"],
  requiresShortSession: false,
};

export const CONFIDENTIAL_OAUTH_CLIENT: Extract<ClientLookupResult, { ok: true }> = {
  ok: true,
  clientId: "canonical-confidential-client",
  type: "confidential",
  orgId: "org-1",
  redirectUris: ["https://camp.example.com/cb"],
  requiresShortSession: false,
};

export function makeAuthApiPostRequest(url: string, body: Record<string, unknown> | string): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
