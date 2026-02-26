/**
 * Admin Settings Route Smoke Tests
 *
 * Verifies that admin settings pages load.
 * Heading assertions scoped to main content to avoid matching sidebar h1.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Settings Pages @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("integrations settings page loads", async ({ page }) => {
    await page.goto("/admin/settings/integrations");
    await expect(page.getByRole("main").getByRole("heading", { name: /integrations/i })).toBeVisible();
  });
});
