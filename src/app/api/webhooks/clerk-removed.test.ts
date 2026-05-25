import { describe, expect, it } from "vitest";

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, "../../../..");

describe("Clerk webhook cutover", () => {
  it("does not expose the legacy Clerk webhook route", () => {
    expect(existsSync(resolve(__dirname, "clerk/route.ts"))).toBe(false);
  });

  it("does not keep the legacy Clerk webhook processor module", () => {
    expect(existsSync(resolve(root, "src/lib/webhooks/clerk.ts"))).toBe(false);
    expect(existsSync(resolve(root, "src/lib/webhooks/__tests__/clerk.test.ts"))).toBe(false);
  });
});
