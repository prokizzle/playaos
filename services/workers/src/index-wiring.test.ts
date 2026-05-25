import { describe, expect, it } from "vitest";

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

describe("workers service wiring", () => {
  it("does not export legacy Cognito auth triggers", () => {
    const source = readFileSync(resolve(__dirname, "index.ts"), "utf8");

    expect(source).not.toContain("./triggers/");
    expect(source).not.toContain("Cognito triggers");
  });
});
