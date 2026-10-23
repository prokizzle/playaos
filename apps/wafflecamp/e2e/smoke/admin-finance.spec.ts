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

  test("payments dashboard loads", async ({ page }) => {
    await page.goto("/admin/payments");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main.getByText("Total Collected", { exact: true })).toBeVisible();
    await expect(main.getByText("Recent Transactions", { exact: true })).toBeVisible();
    await expect(
      main.getByRole("searchbox", { name: "Filter transactions by member, email, or description" }),
    ).toBeVisible();
  });

  test("dues page loads", async ({ page }) => {
    await page.goto("/admin/dues");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("scholarships page loads", async ({ page }) => {
    await page.goto("/admin/scholarships");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("member-tags page loads", async ({ page }) => {
    await page.goto("/admin/member-tags");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("export page loads", async ({ page }) => {
    await page.goto("/admin/bookkeeping/exports");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("active year page loads", async ({ page }) => {
    await page.goto("/admin/bookkeeping/active-year");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("year archive list page loads", async ({ page }) => {
    await page.goto("/admin/bookkeeping/archive");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });
});
