import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authOptions: undefined as { required?: boolean; resourceMetadataPath?: string } | undefined,
  authed: vi.fn(),
  rateLimit: vi.fn(),
}));

vi.mock("@playaos/mcp", () => ({
  registerCampAdminTools: vi.fn(),
  registerCampReadTools: vi.fn(),
  registerCampWriteTools: vi.fn(),
  registerPublicReadTools: vi.fn(),
  registerPublicTools: vi.fn(),
  registerPublicWriteTools: vi.fn(),
}));

vi.mock("mcp-handler", () => ({
  createMcpHandler: vi.fn(() => vi.fn()),
  withMcpAuth: vi.fn(
    (_handler: unknown, _verify: unknown, options: { required?: boolean; resourceMetadataPath?: string }) => {
      mocks.authOptions = options;
      return mocks.authed;
    },
  ),
}));

vi.mock("../../src/lib/mcp-oauth-auth", () => ({
  verifyMcpBearer: vi.fn(),
}));

vi.mock("../../src/lib/mcp-rate-limit", () => ({
  checkMcpRateLimit: (...args: unknown[]) => mocks.rateLimit(...args),
}));

import { GET, OPTIONS, POST } from "./route";

describe("/mcp route auth and CORS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockReturnValue(null);
    mocks.authed.mockResolvedValue(
      new Response('{"error":"invalid_token"}', {
        status: 401,
        headers: { "WWW-Authenticate": 'Bearer resource_metadata="https://api.playaos.app/metadata"' },
      }),
    );
  });

  it("requires auth and points clients at the path-specific resource metadata", () => {
    expect(mocks.authOptions).toEqual({
      required: true,
      resourceMetadataPath: "/.well-known/oauth-protected-resource/mcp",
    });
  });

  it.each([
    ["GET", GET],
    ["POST", POST],
  ])("preserves the %s auth challenge and adds bearer-safe CORS", async (method, handler) => {
    const response = await handler(new Request("https://api.playaos.app/mcp", { method }));

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain("resource_metadata=");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
    expect(response.headers.get("Access-Control-Expose-Headers")).toContain("WWW-Authenticate");
  });

  it("returns a CORS-enabled 503 with Retry-After when the auth path throws", async () => {
    mocks.authed.mockRejectedValueOnce(new Error("(ECHECKOUTTIMEOUT) unable to check out connection from the pool"));

    const response = await POST(new Request("https://api.playaos.app/mcp", { method: "POST" }));

    expect(response.status).toBe(503);
    expect(response.headers.get("Retry-After")).toBe("1");
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    await expect(response.json()).resolves.toEqual({ error: "Service temporarily unavailable" });
  });

  it("answers preflight without invoking auth or rate limiting", () => {
    const response = OPTIONS();

    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Headers")).toContain("MCP-Protocol-Version");
    expect(mocks.authed).not.toHaveBeenCalled();
    expect(mocks.rateLimit).not.toHaveBeenCalled();
  });
});
