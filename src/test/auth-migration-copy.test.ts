import { describe, expect, test } from "vitest";

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();

const migratedCopyTargets = [
  "apps/docs/embed-openapi.json",
  "apps/platform/src/app/settings/page.tsx",
  "e2e/apply.public.spec.ts",
  "e2e/pages/login.page.ts",
  "e2e/smoke/public.public.spec.ts",
  "e2e/user-flows/anonymous.public.spec.ts",
  "packages/portal-infra/src/embed/camp-key.test.ts",
  "packages/sdk/src/components/DuesPaymentWidget.tsx",
  "packages/db/src/supabase-auth-hook-migration.test.ts",
  "packages/db/migrations/001-add-organizations-and-org-id.sql",
  "packages/db/migrations/005-profiles-composite-clerk-user-id-index.sql",
  "packages/db/src/__tests__/rls.integration.test.ts",
  "packages/db/src/rate-limits.integration.test.ts",
  "services/api/src/trpc/context.ts",
  "services/api/src/trpc/routers/__tests__/profiles-gates-behavioral.test.ts",
  "services/api/src/trpc/routers/applications.ts",
  "services/api/src/trpc/routers/onboarding.ts",
  "services/api/src/trpc/routers/payments.ts",
  "src/app/(app)/(public)/apply/actions.ts",
  "src/app/api/embed/v1/applications/route.ts",
  "src/app/api/embed/v1/dues/intent/route.ts",
  "src/app/api/embed/v1/dues/status/route.ts",
  "src/lib/drizzle/__tests__/dues-views.integration.test.ts",
  "src/lib/applications/submit.ts",
] as const;

const staleAuthCopyPatterns = [
  /\bCognito\b/,
  /Clerk JWT/,
  /Clerk org/,
  /Clerk user/,
  /Clerk's middleware/,
  /Clerk hosted/,
  /Clerk login form/,
  /Clerk magic link/,
  /Clerk on the frontend/,
  /TEST_CLERK_ORG_ID/,
  /clerk_org_[ab]_/,
  /clerkReady/,
] as const;

const existingTargets = migratedCopyTargets.filter((p) => existsSync(join(root, p)));

describe("auth migration copy", () => {
  test.each(existingTargets)("%s does not describe migrated auth flows as Clerk or Cognito", (relativePath) => {
    const source = readFileSync(join(root, relativePath), "utf8");

    for (const pattern of staleAuthCopyPatterns) {
      expect(source, `${relativePath} still matches ${pattern}`).not.toMatch(pattern);
    }
  });
});
