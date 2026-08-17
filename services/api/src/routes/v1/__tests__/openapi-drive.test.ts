/**
 * PLA-1108: Drive is not an org-API-key resource. The documented reason lives
 * in the OpenAPI spec (info + Drive tag) so ai-toolkit / PLAYAAI-7 can skip it
 * instead of treating a missing route as unfinished work.
 */

import { describe, expect, it } from "vitest";

import { openApiDocConfig, v1Router } from "../index";

describe("OpenAPI documents Drive exclusion (PLA-1108)", () => {
  const spec = v1Router.getOpenAPIDocument(openApiDocConfig);

  it("declares Drive is not available on camp-scoped API keys", () => {
    const tag = spec.tags?.find((t) => t.name === "Drive");
    const blob = `${spec.info.description ?? ""}\n${tag?.description ?? ""}`.toLowerCase();

    expect(spec.info.description).toMatch(/google drive is not available/i);
    expect(tag).toBeDefined();
    expect(blob).toContain("personal");
    expect(blob).toMatch(/not a person|no user identity/);
  });

  it("does not register Drive file routes", () => {
    const paths = Object.keys(spec.paths ?? {});
    expect(paths.filter((p) => p === "/drive" || p.startsWith("/drive/"))).toEqual([]);
  });
});
