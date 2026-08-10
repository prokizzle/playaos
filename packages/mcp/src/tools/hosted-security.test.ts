import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed"],
  JOINABLE_PACKING_SOURCES: ["community"],
  COMMUNITY_PACKING_LIST: [],
}));
vi.mock("@playa-os/shared/playa", () => ({}));

import { registerCampAdminTools } from "./camp-admin";
import { registerCampReadTools } from "./camp-read";
import { registerCampWriteTools } from "./camp-write";
import { registerPublicTools } from "./public";
import { registerPublicReadTools } from "./public-read";
import { registerPublicWriteTools } from "./public-write";

describe("hosted MCP security metadata", () => {
  it("marks every hosted tool as requiring the supported OAuth scopes", () => {
    const server = new McpServer({ name: "test", version: "0.0.0" });
    registerPublicTools(server);
    registerPublicReadTools(server);
    registerPublicWriteTools(server);
    registerCampAdminTools(server);
    registerCampReadTools(server);
    registerCampWriteTools(server);

    const tools = (
      server as unknown as {
        _registeredTools: Record<string, { _meta?: { securitySchemes?: unknown } }>;
      }
    )._registeredTools;

    // Bumped to 26: playaos_list_packing_sources (read) and playaos_join_packing_source /
    // playaos_leave_packing_source (write) were added so the resolved packing list's opt-in
    // sources are discoverable and actionable, not just readable.
    expect(Object.keys(tools)).toHaveLength(26);
    for (const tool of Object.values(tools)) {
      expect(tool._meta?.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
    }
  });
});
