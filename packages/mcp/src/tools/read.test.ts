import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockValidate = vi.fn();
const mockListProfiles = vi.fn();
const mockGetProfileById = vi.fn();
const mockListDuesPayments = vi.fn();
const mockGetDuesStatus = vi.fn();
const mockListApplications = vi.fn();
const mockListShifts = vi.fn();
const mockGetOrgConfig = vi.fn();
const mockGetBikeById = vi.fn();

vi.mock("@playa-os/db", () => ({
  validateApiKey: (raw: string) => mockValidate(raw),
  listProfiles: (...args: unknown[]) => mockListProfiles(...args),
  getProfileById: (...args: unknown[]) => mockGetProfileById(...args),
  listDuesPayments: (...args: unknown[]) => mockListDuesPayments(...args),
  getDuesStatus: (...args: unknown[]) => mockGetDuesStatus(...args),
  listApplications: (...args: unknown[]) => mockListApplications(...args),
  listShifts: (...args: unknown[]) => mockListShifts(...args),
  getOrgConfig: (...args: unknown[]) => mockGetOrgConfig(...args),
  getBikeById: (...args: unknown[]) => mockGetBikeById(...args),
  InvalidApiKeyError: class extends Error {
    constructor(msg = "Invalid") {
      super(msg);
      this.name = "InvalidApiKeyError";
    }
  },
  InsufficientScopeError: class extends Error {
    constructor(scope: string) {
      super(`API key missing required scope: ${scope}`);
      this.name = "InsufficientScopeError";
    }
  },
}));

import { McpServer } from "@modelcontextprotocol/server";

import { registerReadTools } from "./read";

const ORIGINAL_ENV = process.env.PLAYAOS_API_KEY;
const FULL_SCOPES = ["members:read", "dues:read", "applications:read", "shifts:read", "org:read"];

/**
 * Helper to invoke a tool via the MCP server's internal handler map.
 * We avoid spinning up a real transport by reaching into the underlying
 * request handlers directly.
 */
async function callTool(server: McpServer, name: string, args: Record<string, unknown> = {}) {
  const handlers = (
    server as unknown as { _registeredTools: Record<string, { handler: (args: unknown) => Promise<unknown> }> }
  )._registeredTools;
  const tool = handlers[name];
  if (!tool) throw new Error(`Tool not found: ${name}`);
  return tool.handler(args);
}

describe("registerReadTools", () => {
  let server: McpServer;

  beforeEach(() => {
    process.env.PLAYAOS_API_KEY = "pk_live_test";
    mockValidate.mockReset();
    mockListProfiles.mockReset();
    mockGetProfileById.mockReset();
    mockListDuesPayments.mockReset();
    mockGetDuesStatus.mockReset();
    mockListApplications.mockReset();
    mockListShifts.mockReset();
    mockGetOrgConfig.mockReset();
    mockGetBikeById.mockReset();
    server = new McpServer({ name: "test", version: "0.0.0" });
    registerReadTools(server);
  });

  afterEach(() => {
    if (ORIGINAL_ENV !== undefined) process.env.PLAYAOS_API_KEY = ORIGINAL_ENV;
    else delete process.env.PLAYAOS_API_KEY;
  });

  it("registers org-key read tools", () => {
    const handlers = (server as unknown as { _registeredTools: Record<string, unknown> })._registeredTools;
    expect(Object.keys(handlers).sort()).toEqual([
      "playaos_get_bike",
      "playaos_get_document",
      "playaos_get_member",
      "playaos_get_org",
      "playaos_get_shelter",
      "playaos_list_applications",
      "playaos_list_bikes",
      "playaos_list_documents",
      "playaos_list_dues",
      "playaos_list_groups",
      "playaos_list_members",
      "playaos_list_shelters",
      "playaos_list_shifts",
      "playaos_list_tags",
    ]);
  });

  it("playaos_list_members returns members for valid scope", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListProfiles.mockResolvedValueOnce([{ id: "m-1", name: "Alice" }]);

    const result = (await callTool(server, "playaos_list_members", { role: "member" })) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBeUndefined();
    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed.members).toEqual([{ id: "m-1", name: "Alice" }]);
    expect(mockListProfiles).toHaveBeenCalledWith("org-1", { role: "member", status: undefined });
  });

  it("playaos_list_members returns error when scope is missing", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: ["dues:read"], keyId: "k1" });

    const result = (await callTool(server, "playaos_list_members", {})) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("members:read");
    expect(mockListProfiles).not.toHaveBeenCalled();
  });

  it("playaos_get_member returns error when member not found", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetProfileById.mockResolvedValueOnce(undefined);

    const result = (await callTool(server, "playaos_get_member", {
      memberId: "00000000-0000-0000-0000-000000000000",
    })) as { content: Array<{ text: string }>; isError?: boolean };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toBe("Member not found");
  });

  it("playaos_list_dues fetches both dues payments and status", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockListDuesPayments.mockResolvedValueOnce([{ id: "dp-1" }]);
    mockGetDuesStatus.mockResolvedValueOnce([{ userId: "u-1", balance: "100" }]);

    const result = (await callTool(server, "playaos_list_dues", { year: 2026 })) as {
      content: Array<{ text: string }>;
    };

    const parsed = JSON.parse(result.content[0]!.text);
    expect(parsed.duesPayments).toEqual([{ id: "dp-1" }]);
    expect(parsed.status).toEqual([{ userId: "u-1", balance: "100" }]);
  });

  it("playaos_get_bike looks up by UUID id, not the human-readable bikeId", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetBikeById.mockResolvedValueOnce({ id: "00000000-0000-0000-0000-0000000000b1", bikeId: "BIKE-001" });

    const result = (await callTool(server, "playaos_get_bike", {
      id: "00000000-0000-0000-0000-0000000000b1",
    })) as { content: Array<{ text: string }>; isError?: boolean };

    expect(result.isError).toBeUndefined();
    expect(mockGetBikeById).toHaveBeenCalledWith("00000000-0000-0000-0000-0000000000b1", "org-1");
  });

  it("playaos_get_org returns error when org not found", async () => {
    mockValidate.mockResolvedValueOnce({ orgId: "org-1", scopes: FULL_SCOPES, keyId: "k1" });
    mockGetOrgConfig.mockResolvedValueOnce(undefined);

    const result = (await callTool(server, "playaos_get_org", {})) as {
      content: Array<{ text: string }>;
      isError?: boolean;
    };

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toBe("Organization not found");
  });
});
