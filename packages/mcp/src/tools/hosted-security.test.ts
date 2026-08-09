import { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed"],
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

    // Bumped to 23: playaos_my_resolved_packing_list was folded into playaos_my_packing_list
    // (net -1), and playaos_set_packing_item_status / playaos_hide_packing_item /
    // playaos_unhide_packing_item were added (net +3) so the resolved packing list is
    // actionable, not just readable. This count is a guard: a new tool must be a deliberate
    // addition, and must carry the scopes below.
    expect(Object.keys(tools)).toHaveLength(23);
    for (const tool of Object.values(tools)) {
      expect(tool._meta?.securitySchemes).toEqual([{ type: "oauth2", scopes: ["openid", "profile", "email"] }]);
    }
  });
});
