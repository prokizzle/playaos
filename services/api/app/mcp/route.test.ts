import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  authOptions: undefined as { required?: boolean; resourceMetadataPath?: string } | undefined,
  innerHandler: undefined as ((req: Request) => Promise<Response>) | undefined,
  mcpHandler: vi.fn(),
  authed: vi.fn(),
  rateLimit: vi.fn(),
  accountRateLimit: vi.fn(),
  authThrottle: vi.fn(),
  recordOutcome: vi.fn(),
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
  createMcpHandler: vi.fn(() => mocks.mcpHandler),
  withMcpAuth: vi.fn(
    (
      handler: (req: Request) => Promise<Response>,
      _verify: unknown,
      options: { required?: boolean; resourceMetadataPath?: string },
    ) => {
      mocks.authOptions = options;
      mocks.innerHandler = handler;
      return mocks.authed;
    },
  ),
}));

vi.mock("../../src/lib/mcp-oauth-auth", () => ({
  verifyMcpBearer: vi.fn(),
}));

vi.mock("../../src/lib/mcp-rate-limit", () => ({
  checkMcpRateLimit: (...args: unknown[]) => mocks.rateLimit(...args),
  checkMcpAccountRateLimit: (...args: unknown[]) => mocks.accountRateLimit(...args),
}));

vi.mock("../../src/lib/mcp-auth-guard", () => ({
  checkMcpAuthThrottle: (...args: unknown[]) => mocks.authThrottle(...args),
  recordMcpAuthOutcome: (...args: unknown[]) => mocks.recordOutcome(...args),
}));

import { GET, OPTIONS, POST } from "./route";

describe("/mcp route auth and CORS", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.rateLimit.mockReturnValue(null);
    mocks.accountRateLimit.mockReturnValue(null);
    mocks.authThrottle.mockReturnValue(null);
    mocks.mcpHandler.mockResolvedValue(new Response("{}", { status: 200 }));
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

  it("refuses a throttled IP before authentication and records nothing", async () => {
    mocks.authThrottle.mockReturnValueOnce(new Response("{}", { status: 429, headers: { "Retry-After": "30" } }));

    const response = await POST(new Request("https://api.playaos.app/mcp", { method: "POST" }));

    expect(response.status).toBe(429);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(mocks.authed).not.toHaveBeenCalled();
    expect(mocks.recordOutcome).not.toHaveBeenCalled();
  });

  it("records the auth outcome with the response status", async () => {
    const request = new Request("https://api.playaos.app/mcp", { method: "POST" });
    await POST(request);
    expect(mocks.recordOutcome).toHaveBeenCalledWith(request, 401);
  });

  it("limits verified callers per account, keyed by Supabase user id", async () => {
    const inner = mocks.innerHandler;
    if (!inner) throw new Error("withMcpAuth was not given a handler");
    const req = Object.assign(new Request("https://api.playaos.app/mcp", { method: "POST" }), {
      auth: { extra: { supabaseUserId: "user-1" } },
    });

    expect((await inner(req)).status).toBe(200);
    expect(mocks.accountRateLimit).toHaveBeenCalledWith("user-1");

    mocks.accountRateLimit.mockReturnValueOnce(new Response("{}", { status: 429 }));
    expect((await inner(req)).status).toBe(429);
    expect(mocks.mcpHandler).toHaveBeenCalledTimes(1);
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
