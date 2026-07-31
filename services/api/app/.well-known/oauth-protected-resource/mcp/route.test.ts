import { afterEach, describe, expect, it, vi } from "vitest";

import { GET, OPTIONS } from "./route";

describe("/.well-known/oauth-protected-resource/mcp", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("advertises the account-required MCP and only Supabase-supported OAuth scopes", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    const response = GET(new Request("https://api.playaos.app/.well-known/oauth-protected-resource/mcp"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      resource: "https://api.playaos.app/mcp",
      authorization_servers: ["https://project.supabase.co/auth/v1"],
      scopes_supported: ["openid", "profile", "email"],
      bearer_methods_supported: ["header"],
    });
  });

  it("supports browser preflight", () => {
    const response = OPTIONS();

    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toContain("GET");
  });
});
