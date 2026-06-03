import { describe, expect, test } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const providerCopyTargets = [
  "apps/docs/sdks/sdk.mdx",
  "packages/auth/src/admin-roles.ts",
  "packages/auth/src/errors.ts",
  "packages/sdk/src/PlayaOSProvider.tsx",
  "packages/shared/src/errors.ts",
] as const;

const authTestCopyTargets = [
  "apps/portal/src/app/admin/applications/actions.test.ts",
  "apps/portal/src/app/admin/applications/message-actions.test.ts",
  "apps/portal/src/app/admin/settings/discounts/actions.test.ts",
  "apps/portal/src/app/admin/settings/fees/actions.test.ts",
  "apps/portal/src/app/admin/vendors/actions.test.ts",
  "apps/portal/src/middleware.test.ts",
] as const;

const existingProviderTargets = providerCopyTargets.filter((p) => existsSync(join(root, p)));
const existingAuthTestTargets = authTestCopyTargets.filter((p) => existsSync(join(root, p)));
const applyActionsTestPath = join(root, "src/app/(app)/(public)/apply/actions.test.ts");
const hasApplyActionsTest = existsSync(applyActionsTestPath);

describe("stale Clerk copy cleanup", () => {
  test.each(existingProviderTargets)("%s avoids Clerk as a provider comparison", (relativePath) => {
    const source = readFileSync(join(root, relativePath), "utf8");

    expect(source, `${relativePath} still mentions Clerk`).not.toContain("Clerk");
  });

  if (hasApplyActionsTest) {
    test("public apply action tests no longer mock the removed Clerk package", () => {
      const source = readFileSync(applyActionsTestPath, "utf8");

      expect(source).not.toContain("@clerk/nextjs/server");
      expect(source).not.toContain("clerkClient");
    });
  }

  test.each(existingAuthTestTargets)("%s avoids stale Clerk auth test copy", (relativePath) => {
    const source = readFileSync(join(root, relativePath), "utf8");

    expect(source).not.toContain("Mock Clerk auth");
    expect(source).not.toContain("Bearer clerk-token");
  });
});
