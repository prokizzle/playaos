import { describe, expect, it } from "vitest";

import {
  buildAgentPrompt,
  buildDeveloperPrompt,
  DEVELOPER_SETUP_INSTRUCTIONS,
} from "../../packages/shared/src/developer-setup";
import { generateReference, generateScopes, replaceGeneratedBlock } from "../../scripts/generate-docs";

describe("generated developer documentation", () => {
  it("documents every HTTP operation, merges tag casing, and preserves established URLs", () => {
    const result = generateReference({
      paths: {
        "/members": { get: { tags: ["Members"], summary: "Members" }, post: { tags: ["members"] }, parameters: {} },
        "/members/{id}": { get: { tags: ["Members"] }, delete: { tags: ["Members"] } },
      },
    });
    expect([...result.pages.keys()]).toEqual([
      "api-reference/members/list",
      "api-reference/members/post-members",
      "api-reference/members/get",
      "api-reference/members/delete-members-id",
    ]);
    expect(result.navigation).toEqual([{ group: "Members", pages: [...result.pages.keys()] }]);
    expect(result.resources).toContain("[Browse endpoints](/api-reference/members/list)");
    expect([...result.pages.values()].join("\n")).toContain("openapi: DELETE /members/{id}");
  });

  it("rejects untagged operations and page name collisions instead of hiding endpoints", () => {
    expect(() => generateReference({ paths: { "/members": { get: {} } } })).toThrow("Missing resource tag");
    expect(() =>
      generateReference({
        paths: {
          "/thing/{id}": { get: { tags: ["Thing"] } },
          "/thing/id": { get: { tags: ["Thing"] } },
        },
      }),
    ).toThrow("Duplicate API page");
  });

  it("fails on a scope with no description and retains authored prose around generated blocks", () => {
    expect(generateScopes(["members:write", "members:read"])).toContain("`members:write` | Manage member records");
    expect(() => generateScopes(["new-resource:read"])).toThrow("Undocumented scope");
    expect(
      replaceGeneratedBlock("Before\n{/* BEGIN GENERATED X */}\nstale\n{/* END GENERATED X */}\nAfter", "X", "fresh"),
    ).toBe("Before\n{/* BEGIN GENERATED X */}\nfresh\n{/* END GENERATED X */}\nAfter");
    expect(() => replaceGeneratedBlock("missing", "X", "fresh")).toThrow("Missing generated block");
  });

  it("keeps developer and personal-agent credentials in their own setup prompts", () => {
    const prompt = buildDeveloperPrompt(
      {
        orgId: "org-1",
        orgSlug: "camp",
        clientId: "public-client",
        confidentialClientId: "secret-client",
        apiBaseUrl: "https://api.playaos.app",
        embedBaseUrl: "https://camp.playaos.app",
        authBaseUrl: "https://auth.playaos.app",
        skillUrl: "https://playaos.app/skills/playaos-sdk-setup.md",
      },
      "pk_live_new",
      "new-secret",
    );
    expect(prompt).toContain(DEVELOPER_SETUP_INSTRUCTIONS);
    expect(prompt).toContain("PLAYAOS_API_KEY=pk_live_new");
    expect(prompt).toContain("PLAYAOS_CLIENT_SECRET=new-secret");
    expect(prompt).toContain("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID=secret-client");
    expect(buildAgentPrompt("MCP", "pk_user_new")).toContain("Authorization: Bearer pk_user_new");
    expect(buildAgentPrompt("MCP")).toContain("Use OAuth");
  });
});
