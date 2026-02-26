/**
 * High-Value Workflow Tests (P1)
 *
 * Tests important but non-critical workflows: directory, documents, inventory, shifts.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Directory Workflows @integration", () => {
  // Use admin to bypass dues gate (non-admin members need paid dues to see directory)
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("directory shows member cards", async ({ page }) => {
    await page.goto("/member/directory");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Should show member cards or empty state
    const main = page.getByRole("main");
    const hasCards = await main
      .locator(".card")
      .first()
      .isVisible()
      .catch(() => false);
    const hasEmpty = await main
      .getByText(/no members found/i)
      .isVisible()
      .catch(() => false);
    expect(hasCards || hasEmpty).toBe(true);
  });

  test("directory search filters members", async ({ page }) => {
    await page.goto("/member/directory");

    // Search input should be present
    const searchInput = page.getByPlaceholder(/search by name/i);
    await expect(searchInput).toBeVisible();

    // Type a search query - should not error
    await searchInput.fill("test");
    // Allow time for filtering
    await page.waitForTimeout(500);

    // Page should still be functional
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("directory filter buttons work", async ({ page }) => {
    await page.goto("/member/directory");

    // Should have "All" filter button
    const allButton = page.getByRole("link", { name: "All" });
    await expect(allButton).toBeVisible();

    // Should have "Attending" filter option
    const attendingButton = page.getByRole("link", { name: /attending/i });
    await expect(attendingButton).toBeVisible();
  });
});

test.describe("Documents Workflows @integration", () => {
  test("member documents page shows document sections", async ({ page, authenticateAs }) => {
    await authenticateAs("member-complete");
    await page.goto("/member/documents");

    await expect(page.getByRole("main").getByRole("heading", { name: "Documents", exact: true })).toBeVisible();

    // Should show document sections
    const main = page.getByRole("main");
    const hasRequired = await main
      .getByText(/required/i)
      .isVisible()
      .catch(() => false);
    const hasResources = await main
      .getByText(/resource/i)
      .isVisible()
      .catch(() => false);
    const hasDocList = await main
      .locator(".card")
      .first()
      .isVisible()
      .catch(() => false);
    expect(hasRequired || hasResources || hasDocList).toBe(true);
  });

  test("admin documents page loads", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/documents");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });
});

test.describe("Inventory Workflows @integration", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("inventory page shows stats cards", async ({ page }) => {
    await page.goto("/admin/inventory");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Should show stat cards
    const main = page.getByRole("main");
    await expect(main.getByText(/item types/i)).toBeVisible();
    await expect(main.getByText(/total items/i)).toBeVisible();
  });

  test("inventory category filter works", async ({ page }) => {
    await page.goto("/admin/inventory");

    // Category filter should be present
    const categoryFilter = page.locator("#filter-category");
    await expect(categoryFilter).toBeVisible();

    // Select a category
    await categoryFilter.selectOption({ index: 1 });

    // Click filter button
    await page.getByRole("button", { name: /filter/i }).click();

    // Page should still be functional
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("smart shopping list page loads", async ({ page }) => {
    await page.goto("/admin/inventory/smart-list");

    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });
});

test.describe("Shifts Workflows @integration", () => {
  test("member shifts page loads", async ({ page, authenticateAs }) => {
    await authenticateAs("member-complete");
    await page.goto("/member/shifts");

    // Should show shifts content
    const main = page.getByRole("main");
    await expect(main.getByRole("heading").first()).toBeVisible();
  });

  test("admin shifts page shows calendar", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/shifts");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Should have shift management buttons
    const main = page.getByRole("main");
    const hasAddShift = await main
      .getByRole("button", { name: /add shift/i })
      .isVisible()
      .catch(() => false);
    const hasBulkCreate = await main
      .getByRole("button", { name: /bulk create/i })
      .isVisible()
      .catch(() => false);
    expect(hasAddShift || hasBulkCreate).toBe(true);
  });

  test("admin shifts page has action buttons", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/shifts");

    // Should have key action buttons
    await expect(page.getByRole("button", { name: /add shift/i })).toBeVisible();
  });
});
