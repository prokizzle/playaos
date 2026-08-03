import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ToolExtra } from "./account-auth";

const mockListListingsByOwner = vi.fn();
const mockListPersonalItems = vi.fn();

vi.mock("@playa-os/db", () => ({
  listListingsByOwner: (...a: unknown[]) => mockListListingsByOwner(...a),
  listPersonalItems: (...a: unknown[]) => mockListPersonalItems(...a),
}));

import { registerPublicReadTools } from "./public-read";

type ToolResult = { content: Array<{ text: string }>; isError?: boolean; structuredContent?: Record<string, unknown> };

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicReadTools(server);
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

function payload(r: ToolResult): unknown {
  return JSON.parse(r.content[0].text);
}

const USER = "11111111-1111-4111-8111-111111111111";
const AUTHED = {
  http: { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER, email: "owner@example.com" } } },
};
/** A read-only token — reading your own data must still work. */
const READ_ONLY = { http: { authInfo: { scopes: ["public:read"], extra: { supabaseUserId: USER } } } };
const ANON = {};

const READ_TOOLS: Array<[string, Record<string, unknown>]> = [
  ["playaos_my_listings", {}],
  ["playaos_my_packing_list", {}],
];

describe("registerPublicReadTools", () => {
  beforeEach(() => vi.clearAllMocks());

  it("my_listings errors (does not read) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_my_listings", {}, ANON);
    expect(r.isError).toBe(true);
    expect(mockListListingsByOwner).not.toHaveBeenCalled();
  });

  it("my_listings returns the caller's own listings", async () => {
    mockListListingsByOwner.mockResolvedValue([{ id: "L1", title: "Free bike", status: "active" }]);
    const r = await callTool(makeServer(), "playaos_my_listings", {}, AUTHED);
    expect(mockListListingsByOwner).toHaveBeenCalledWith(USER);
    expect(r.isError).toBeFalsy();
    expect(payload(r)).toEqual({ listings: [{ id: "L1", title: "Free bike", status: "active" }] });
  });

  it("my_packing_list returns the caller's own items", async () => {
    mockListPersonalItems.mockResolvedValue([{ id: "I1", name: "Tent", category: "shelter" }]);
    const r = await callTool(makeServer(), "playaos_my_packing_list", {}, AUTHED);
    expect(mockListPersonalItems).toHaveBeenCalledWith(USER);
    expect(r.isError).toBeFalsy();
    expect(payload(r)).toEqual({ items: [{ id: "I1", name: "Tent", category: "shelter" }] });
  });

  it.each(READ_TOOLS)("%s works on a read-only token (no write scope required)", async (tool) => {
    mockListListingsByOwner.mockResolvedValue([]);
    mockListPersonalItems.mockResolvedValue([]);
    const r = await callTool(makeServer(), tool, {}, READ_ONLY);
    expect(r.isError).toBeFalsy();
  });

  it.each(READ_TOOLS)("%s errors without an account", async (tool) => {
    const r = await callTool(makeServer(), tool, {}, ANON);
    expect(r.isError).toBe(true);
    expect(mockListListingsByOwner).not.toHaveBeenCalled();
    expect(mockListPersonalItems).not.toHaveBeenCalled();
  });
});
