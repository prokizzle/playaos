import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("API service app wiring", () => {
  it("does not mount legacy Clerk webhooks", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");

    expect(source).not.toContain("webhooks/clerk");
    expect(source).not.toContain("/webhooks/clerk");
  });
});
