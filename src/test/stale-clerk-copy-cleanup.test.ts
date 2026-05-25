import { describe, expect, test } from "vitest";

import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const providerCopyTargets = [
  "apps/docs/sdks/sdk.mdx",
  "packages/auth/src/admin-roles.ts",
  "packages/auth/src/errors.ts",
  "packages/sdk/src/PlayaOSProvider.tsx",
  "packages/shared/src/errors.ts",
] as const;

describe("stale Clerk copy cleanup", () => {
  test.each(providerCopyTargets)("%s avoids Clerk as a provider comparison", (relativePath) => {
    const source = readFileSync(join(root, relativePath), "utf8");

    expect(source, `${relativePath} still mentions Clerk`).not.toContain("Clerk");
  });

  test("public apply action tests no longer mock the removed Clerk package", () => {
    const source = readFileSync(join(root, "src/app/(app)/(public)/apply/actions.test.ts"), "utf8");

    expect(source).not.toContain("@clerk/nextjs/server");
    expect(source).not.toContain("clerkClient");
  });
});
