import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListUserCamps = vi.fn();
vi.mock("@playa-os/db", () => ({
  listUserCamps: (...a: unknown[]) => mockListUserCamps(...a),
}));

import { registerCampAdminTools } from "./camp-admin";

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerCampAdminTools(server);
  return server;
}

function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<ToolResult> {
  const handlers = (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<ToolResult> }>;
    }
  )._registeredTools;
  return handlers[name].handler(args, extra);
}

const USER = "11111111-1111-4111-8111-111111111111";
const AUTHED = { http: { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER } } } };

describe("playaos_my_camps", () => {
  beforeEach(() => vi.clearAllMocks());

  it("errors (does not read) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_my_camps", {}, {});
    expect(r.isError).toBe(true);
    expect(mockListUserCamps).not.toHaveBeenCalled();
  });

  it("returns the caller's camps (slug/name/role, no internal orgId)", async () => {
    mockListUserCamps.mockResolvedValue({
      camps: [
        { orgId: "org-1", name: "Waffles", slug: "waffles", role: "admin" },
        { orgId: "org-2", name: "Pancakes", slug: "pancakes", role: "member" },
      ],
      isPlatformAdmin: true,
    });
    const r = await callTool(makeServer(), "playaos_my_camps", {}, AUTHED);
    expect(mockListUserCamps).toHaveBeenCalledWith(USER);
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(r.content[0].text)).toEqual({
      camps: [
        { slug: "waffles", name: "Waffles", role: "admin" },
        { slug: "pancakes", name: "Pancakes", role: "member" },
      ],
    });
  });
});
