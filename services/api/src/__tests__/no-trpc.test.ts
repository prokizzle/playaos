import { describe, expect, it } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(__dirname, "..");
const pkg = JSON.parse(readFileSync(resolve(apiRoot, "../package.json"), "utf8")) as {
  dependencies?: Record<string, string>;
};

/**
 * PLA-1005 / ADR-054 — tRPC is retired. Keep these assertions so agents cannot
 * quietly reintroduce routers or the /trpc mount.
 */
describe("no tRPC surface (PLA-1005)", () => {
  it("does not keep a services/api/src/trpc tree", () => {
    expect(existsSync(resolve(apiRoot, "trpc"))).toBe(false);
  });

  it("does not mount /trpc on the Hono app", () => {
    const source = readFileSync(resolve(apiRoot, "index.ts"), "utf8");
    expect(source).not.toContain("/trpc");
    expect(source).not.toContain("trpcServer");
    expect(source).not.toContain("@hono/trpc-server");
  });

  it("does not declare tRPC runtime dependencies", () => {
    const deps = pkg.dependencies ?? {};
    expect(deps["@trpc/server"]).toBeUndefined();
    expect(deps["@hono/trpc-server"]).toBeUndefined();
    expect(deps.superjson).toBeUndefined();
  });
});
