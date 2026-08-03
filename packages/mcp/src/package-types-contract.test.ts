import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  types?: string;
  exports?: { "."?: { types?: string } };
  files?: string[];
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};

describe("PLA-985 published types contract", () => {
  it("points types at dist (not src — src is not in the npm tarball)", () => {
    expect(pkg.types).toBe("./dist/index.d.ts");
    expect(pkg.exports?.["."]?.types).toBe("./dist/index.d.ts");
    expect(pkg.files).toEqual(expect.arrayContaining(["dist"]));
    expect(pkg.files).not.toContain("src");
  });

  it("declares the MCP server SDK as an optional peer for .d.ts resolution", () => {
    expect(pkg.peerDependencies?.["@modelcontextprotocol/server"]).toMatch(/^\^2\./);
    expect(pkg.peerDependenciesMeta?.["@modelcontextprotocol/server"]?.optional).toBe(true);
  });

  // The v1 monolith is a different package, not an older range of this one, so a
  // consumer left on it resolves our .d.ts against types that no longer exist.
  // Keeping it out of the manifest entirely is what makes that a clean install
  // failure rather than a confusing type error (ADR-068).
  it("no longer declares the v1 monolith package", () => {
    expect(pkg.peerDependencies?.["@modelcontextprotocol/sdk"]).toBeUndefined();
    expect(pkg.peerDependenciesMeta?.["@modelcontextprotocol/sdk"]).toBeUndefined();
  });
});
