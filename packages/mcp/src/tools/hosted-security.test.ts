import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed", "camp_has"],
  PACKING_ITEM_CARD_ACTIONS: ["have", "need", "nope", "packed", "camp_has", "hide"],
  JOINABLE_PACKING_SOURCES: ["community"],
  CONTAINER_TYPES: ["hdx_tote", "suitcase", "box", "bag", "other"],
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

    // 34: prior 27 + container list/pack tools (list_containers, list_packed_items,
    // create/update/delete_container, pack_item, unpack_item).
    expect(Object.keys(tools)).toHaveLength(34);
    for (const tool of Object.values(tools)) {
      expect(tool._meta?.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
    }
  });
});
