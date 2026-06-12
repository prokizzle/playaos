import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const platformRoot = join(__dirname, "../../");

describe("platform next config", () => {
  it("allows branding image Server Actions above Next's 1MB default", () => {
    const nextConfig = readFileSync(join(platformRoot, "next.config.ts"), "utf8");

    expect(nextConfig).toContain("serverActions");
    expect(nextConfig).toContain('bodySizeLimit: "6mb"');
  });
});
