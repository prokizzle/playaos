import { describe, expect, test } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const portalAuthCopyTargets = [
  "apps/portal/src/app/login/sso-callback/page.tsx",
  "apps/portal/src/lib/login-redirect.ts",
  "src/app/api/webhooks/resend/route.test.ts",
  "src/lib/auth/portal.ts",
] as const;

const existingTargets = portalAuthCopyTargets.filter((p) => existsSync(join(root, p)));

describe("portal auth copy", () => {
  test.each(existingTargets)("%s does not describe current auth flow as Clerk-backed", (relativePath) => {
    const source = readFileSync(join(root, relativePath), "utf8");

    expect(source, `${relativePath} still has stale Clerk wording`).not.toContain("Clerk");
  });
});
