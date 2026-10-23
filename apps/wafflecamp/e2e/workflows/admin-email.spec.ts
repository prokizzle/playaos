/**
 * Admin Email Broadcast Workflow Tests
 *
 * Verifies the email broadcast composer UI: recipient filtering,
 * tab switching, preview, and form field interactions.
 *
 * Does NOT actually send emails to avoid requiring Resend API keys.
 * Instead verifies the compose → filter → preview flow works correctly.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin Email Broadcast @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("compose form loads with correct fields and tabs", async ({ page }) => {
    await page.goto("/admin/email");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Email Broadcasts" })).toBeVisible();

    // Verify header links
    await expect(main.getByRole("link", { name: "View Templates" })).toBeVisible();
    await expect(main.getByRole("link", { name: "View History" })).toBeVisible();

    // Verify compose form
    await expect(main.getByRole("heading", { name: "Compose Broadcast" })).toBeVisible();
    await expect(main.locator("#subject")).toBeVisible();
    await expect(main.locator("#body")).toBeVisible();

    // Verify recipients card with tabs
    await expect(main.getByRole("heading", { name: "Recipients" })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Filter" })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Tags" })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Members" })).toBeVisible();
    await expect(main.getByRole("tab", { name: "Segment" })).toBeVisible();
  });

  test("filter tab → preview recipients → shows count", async ({ page }) => {
    await page.goto("/admin/email");

    const main = page.getByRole("main");

    // Filter tab is active by default — "Active members" checkbox should be checked
    const activeCheckbox = main.locator("#active");
    await expect(activeCheckbox).toBeChecked();

    // Click "Preview Recipients" button
    await main.getByRole("button", { name: "Preview Recipients" }).click();

    // Should show recipient count badge (badge element, not the submit button)
    await expect(main.locator(".badge-secondary").getByText(/\d+ recipients/)).toBeVisible({ timeout: 10_000 });
  });

  test("segment tab → shows segment options with counts", async ({ page }) => {
    await page.goto("/admin/email");

    const main = page.getByRole("main");

    // Switch to Segment tab
    await main.getByRole("tab", { name: "Segment" }).click();

    // Should show segment radio options
    await expect(main.getByText("Unpaid Dues")).toBeVisible({ timeout: 10_000 });
    await expect(main.getByText("RV Fees Owed")).toBeVisible();
  });

  test("members tab → search and select member", async ({ page }) => {
    await page.goto("/admin/email");

    const main = page.getByRole("main");

    // Switch to Members tab
    await main.getByRole("tab", { name: "Members" }).click();

    // Search for a member
    const searchInput = main.getByPlaceholder("Search members...");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("admin");

    // Wait for search results to appear
    await expect(main.getByText("admin@waffles.local").first()).toBeVisible({ timeout: 10_000 });

    // Click to select the member
    await main.getByText("admin@waffles.local").first().click();

    // Should show "Selected (1)" section
    await expect(main.getByText("Selected (1)")).toBeVisible();

    // Preview button should appear
    await expect(main.getByRole("button", { name: /Preview Recipients \(1 member\)/ })).toBeVisible();
  });

  test("email history page loads with stats and table", async ({ page }) => {
    await page.goto("/admin/email/history");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Email Broadcast History" })).toBeVisible();

    // Verify stats cards
    await expect(main.getByText("Total Campaigns")).toBeVisible();
    await expect(main.getByText("Total Sent")).toBeVisible();
    await expect(main.getByText("Total Opens")).toBeVisible();
    await expect(main.getByText("Total Clicks")).toBeVisible();

    // Verify table exists (may be empty)
    await expect(main.getByRole("table")).toBeVisible();
  });
});
