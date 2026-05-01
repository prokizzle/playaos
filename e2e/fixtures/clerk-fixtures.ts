import { setupClerkTestingToken } from "@clerk/testing/playwright";
import { test as base } from "@playwright/test";

/**
 * Playwright test object that auto-injects a Clerk Testing Token before each
 * test. Use this in any spec running against a Clerk-protected route — it
 * bypasses bot detection without per-test boilerplate.
 *
 * Usage:
 *   import { test } from "../fixtures/clerk-fixtures";
 *   test("admin dashboard renders", async ({ page }) => { ... });
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await setupClerkTestingToken({ page });
    await use(page);
  },
});

export { expect } from "@playwright/test";
