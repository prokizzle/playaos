import { describe, expect, it } from "vitest";

import { MCP_OAUTH_SCOPES, requiredAccountToolMeta } from "./security";

describe("requiredAccountToolMeta", () => {
  it("preserves existing metadata and advertises the supported OAuth scopes", () => {
    expect(requiredAccountToolMeta({ ui: { resourceUri: "ui://widget/test.html" } })).toEqual({
      ui: { resourceUri: "ui://widget/test.html" },
      securitySchemes: [{ type: "oauth2", scopes: [...MCP_OAUTH_SCOPES] }],
    });
  });
});
