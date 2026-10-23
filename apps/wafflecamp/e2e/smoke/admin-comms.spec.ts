/**
 * Admin Communications Route Smoke Tests
 *
 * Verifies that communication-related admin pages load.
 * Heading assertions scoped to main content to avoid matching sidebar h1.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Communications Pages @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("email page loads", async ({ page }) => {
    await page.goto("/admin/email");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("email history page loads", async ({ page }) => {
    await page.goto("/admin/email/history");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("waffolympics page loads", async ({ page }) => {
    await page.goto("/admin/waffolympics");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("reports page loads", async ({ page }) => {
    await page.goto("/admin/reports");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("reports meals page loads", async ({ page }) => {
    await page.goto("/admin/reports/meals");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("audit page loads", async ({ page }) => {
    await page.goto("/admin/audit");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("email templates page loads", async ({ page }) => {
    await page.goto("/admin/email/templates");
    await expect(page.getByRole("main").getByRole("heading", { name: /email templates/i })).toBeVisible();
  });

  test("notifications page loads", async ({ page }) => {
    await page.goto("/admin/notifications");
    await expect(page.getByRole("main").getByRole("heading", { name: /push notifications/i })).toBeVisible();
  });

  test("readiness report page loads", async ({ page }) => {
    await page.goto("/admin/reports/readiness");
    await expect(page.getByRole("main").getByRole("heading", { name: /member readiness/i })).toBeVisible();
  });
});
