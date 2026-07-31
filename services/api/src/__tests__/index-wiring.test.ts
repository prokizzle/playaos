import { describe, expect, it } from "vitest";

import { app } from "../index";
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

  it("does not mount retired tRPC (PLA-1005)", () => {
    const source = readFileSync(resolve(__dirname, "../index.ts"), "utf8");

    expect(source).not.toContain("/trpc");
    expect(source).not.toContain("trpcServer");
  });

  it("rejects oversized request bodies before route handling", async () => {
    const body = "x".repeat(10 * 1024 * 1024);

    const response = await app.request("/api/v1/org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    });

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toEqual({
      error: "Payload too large",
      code: "PAYLOAD_TOO_LARGE",
    });
  });
});
