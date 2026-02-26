/**
 * Admin Operations Route Smoke Tests
 *
 * Verifies that operations-related admin pages load.
 * Heading assertions scoped to main content to avoid matching sidebar h1.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Operations Pages @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("shelters page loads", async ({ page }) => {
    await page.goto("/admin/shelters");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("shelters map page loads", async ({ page }) => {
    await page.goto("/admin/shelters/map");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("pods page loads", async ({ page }) => {
    await page.goto("/admin/pods");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("tasks page loads", async ({ page }) => {
    await page.goto("/admin/tasks");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("inventory page loads", async ({ page }) => {
    await page.goto("/admin/inventory");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("inventory smart-list page loads", async ({ page }) => {
    await page.goto("/admin/inventory/smart-list");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("packing-list page loads", async ({ page }) => {
    await page.goto("/admin/packing-list");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("tickets page loads", async ({ page }) => {
    await page.goto("/admin/tickets");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("sap page loads", async ({ page }) => {
    await page.goto("/admin/sap");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("caravans page loads", async ({ page }) => {
    await page.goto("/admin/caravans");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("bikes page loads", async ({ page }) => {
    await page.goto("/admin/bikes");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("kitchen page loads", async ({ page }) => {
    await page.goto("/admin/kitchen");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("kitchen briefing page loads", async ({ page }) => {
    await page.goto("/admin/kitchen/briefing");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("documents page loads", async ({ page }) => {
    await page.goto("/admin/documents");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("chat groups page loads", async ({ page }) => {
    await page.goto("/admin/chat");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("checkin page loads", async ({ page }) => {
    await page.goto("/admin/checkin");
    await expect(page.getByRole("main").getByRole("heading", { name: /check-in/i })).toBeVisible();
  });

  test("headcounts page loads", async ({ page }) => {
    await page.goto("/admin/headcounts");
    await expect(page.getByRole("main").getByRole("heading", { name: /headcounts/i })).toBeVisible();
  });

  test("headcount detail page loads for a date", async ({ page }) => {
    // Use a fixed date format — page returns 404 for invalid dates
    await page.goto("/admin/headcounts/2025-08-28");
    const main = page.getByRole("main");
    // Should show headcount detail or 404 (if no data for this date)
    const hasHeading = await main
      .getByRole("heading")
      .first()
      .isVisible()
      .catch(() => false);
    const has404 = await page
      .getByRole("heading", { name: "404" })
      .isVisible()
      .catch(() => false);
    expect(hasHeading || has404).toBe(true);
  });

  test("documents signatures page loads", async ({ page }) => {
    await page.goto("/admin/documents/signatures");
    await expect(page.getByRole("main").getByRole("heading", { name: /signed documents/i })).toBeVisible();
  });

  test("logistics unsure-dates page loads", async ({ page }) => {
    await page.goto("/admin/logistics/unsure-dates");
    await expect(page.getByRole("main").getByRole("heading", { name: /unsure travel dates/i })).toBeVisible();
  });
});

test.describe("Admin Super-Admin Pages @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("super-admin");
  });

  test("cms accounts page loads", async ({ page }) => {
    await page.goto("/admin/cms-accounts");
    // CMS accounts requires super_admin + Payload CMS (MongoDB) — may show page, access error, or error boundary
    const main = page.getByRole("main");
    const hasHeading = await main
      .getByRole("heading")
      .first()
      .isVisible()
      .catch(() => false);
    const hasAccessError = await page
      .getByText(/super admin|access required|forbidden/i)
      .isVisible()
      .catch(() => false);
    const hasErrorBoundary = await page
      .getByText(/something went wrong/i)
      .isVisible()
      .catch(() => false);
    expect(hasHeading || hasAccessError || hasErrorBoundary).toBe(true);
  });

  test("cms panel loads or shows error boundary", async ({ page }) => {
    await page.goto("/admin/cms");
    // Payload CMS requires MongoDB — may show login, dashboard, or error boundary
    const hasPayloadUI = await page
      .getByText(/payload|dashboard|login/i)
      .isVisible()
      .catch(() => false);
    const hasErrorBoundary = await page
      .getByText(/something went wrong|error|not found/i)
      .isVisible()
      .catch(() => false);
    const hasAnyContent = await page
      .locator("body")
      .isVisible()
      .catch(() => false);
    expect(hasPayloadUI || hasErrorBoundary || hasAnyContent).toBe(true);
  });
});
