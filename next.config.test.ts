import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";

describe("Next workspace package transpilation", () => {
  it("does not transpile the removed Clerk auth UI package", () => {
    const source = readFileSync("next.config.mjs", "utf8");

    expect(source).not.toContain("@playaos/auth-ui");
  });
});
