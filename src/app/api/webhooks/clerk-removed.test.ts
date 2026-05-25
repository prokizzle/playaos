import { describe, expect, it } from "vitest";

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("Clerk webhook cutover", () => {
  it("does not expose the legacy Clerk webhook route", () => {
    expect(existsSync(resolve(__dirname, "clerk/route.ts"))).toBe(false);
  });
});
