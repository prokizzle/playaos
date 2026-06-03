// @vitest-environment node

import { describe, expect, it, vi } from "vitest";

vi.mock("./rate-limit", () => ({
  checkAuthApiRateLimit: vi.fn().mockReturnValue(true),
}));
vi.mock("./oauth-client", () => ({
  lookupClient: vi.fn(),
}));

import type { NextRequest } from "next/server";

import { z } from "zod";

import { authApiOptionsResponse, lookupAuthApiClient, parseAuthApiPost } from "./auth-api-route";
import { lookupClient } from "./oauth-client";
import { checkAuthApiRateLimit } from "./rate-limit";

const schema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().optional(),
});

function postRequest(body: unknown): NextRequest {
  return new Request("https://auth.playaos.app/api/auth/v1/exchange", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://camp.playaos.app" },
    body: JSON.stringify(body),
  }) as NextRequest;
}

describe("authApiOptionsResponse", () => {
  it("returns 204 with CORS headers", () => {
    const res = authApiOptionsResponse(
      new Request("https://auth.playaos.app/api/auth/v1/exchange", {
        method: "OPTIONS",
        headers: { origin: "https://camp.playaos.app" },
      }) as NextRequest,
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://camp.playaos.app");
  });
});

describe("parseAuthApiPost", () => {
  it("rejects invalid JSON", async () => {
    const req = new Request("https://auth.playaos.app/api/auth/v1/exchange", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{",
    }) as NextRequest;
    const result = await parseAuthApiPost(req, schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      expect(await result.response.json()).toEqual({ error: "Invalid JSON" });
    }
  });

  it("rejects schema violations", async () => {
    const result = await parseAuthApiPost(postRequest({}), schema);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(400);
  });

  it("rejects when rate limited", async () => {
    vi.mocked(checkAuthApiRateLimit).mockReturnValueOnce(false);
    const result = await parseAuthApiPost(postRequest({ client_id: "pk" }), schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(429);
      expect(await result.response.json()).toEqual({ error: "rate_limit_exceeded" });
    }
  });

  it("returns parsed data when valid", async () => {
    const result = await parseAuthApiPost(postRequest({ client_id: "pk" }), schema);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.client_id).toBe("pk");
  });
});

describe("lookupAuthApiClient", () => {
  it("maps client lookup failures to 401 invalid_client", async () => {
    vi.mocked(lookupClient).mockResolvedValueOnce({ ok: false, reason: "not_found" });
    const cors = { "Cache-Control": "no-store" };
    const result = await lookupAuthApiClient("pk", undefined, cors);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect(await result.response.json()).toEqual({ error: "invalid_client" });
    }
  });

  it("returns client on success", async () => {
    vi.mocked(lookupClient).mockResolvedValueOnce({
      ok: true,
      clientId: "pk",
      type: "public",
      orgId: "org-1",
      redirectUris: [],
      requiresShortSession: false,
    });
    const result = await lookupAuthApiClient("pk", undefined, {});
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.client.orgId).toBe("org-1");
  });
});
