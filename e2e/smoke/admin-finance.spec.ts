/**
 * Admin Finance Route Smoke Tests
 *
 * Verifies that finance-related admin pages load.
 * Heading assertions scoped to main content to avoid matching sidebar h1.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Finance Pages @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("dues page loads", async ({ page }) => {
    await page.goto("/admin/dues");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("scholarships page loads", async ({ page }) => {
    await page.goto("/admin/scholarships");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("budget page loads", async ({ page }) => {
    await page.goto("/admin/budget");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("vendors page loads", async ({ page }) => {
    await page.goto("/admin/vendors");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("member-tags page loads", async ({ page }) => {
    await page.goto("/admin/member-tags");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("export page loads", async ({ page }) => {
    await page.goto("/admin/export");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });
});
