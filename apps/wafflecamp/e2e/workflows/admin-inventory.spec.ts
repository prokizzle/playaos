/**
 * Admin Inventory Workflow Tests
 *
 * Verifies inventory item CRUD, quantity editing, and smart shopping list page.
 * Uses Supabase REST API for cleanup to avoid test data pollution.
 *
 * Runs serially since add/edit/delete tests share the same item state.
 */

import { expect, test } from "../fixtures/auth-fixtures";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** Delete rows from a Supabase table via REST API */
async function supabaseDelete(request: import("@playwright/test").APIRequestContext, table: string, params: string) {
  await request.delete(`${SUPABASE_URL}/rest/v1/${table}?${params}`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
    },
  });
}

test.describe("Admin Inventory Workflows @admin", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("add item → appears in inventory table", async ({ page, request }, testInfo) => {
    // Clean up any leftover test items
    await supabaseDelete(request, "inventory_items", `name=like.E2E+Test+Item+W${testInfo.workerIndex}*`);

    await page.goto("/admin/inventory");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Inventory", level: 1 })).toBeVisible();

    // Verify stats cards
    await expect(main.getByText("Item Types")).toBeVisible();
    await expect(main.getByText("Total Items")).toBeVisible();

    // Click "+ Add Item" to expand the form
    await main.getByRole("button", { name: "+ Add Item" }).click();

    // Form should expand with heading
    await expect(main.getByRole("heading", { name: "Add Inventory Item" })).toBeVisible();

    // Fill in the form
    await page.locator("#inventory-name").fill(`E2E Test Item W${testInfo.workerIndex}`);
    await page.locator("#inventory-category").selectOption("tools");
    await page.locator("#inventory-location").selectOption("container_b1");
    await page.locator("#inventory-qty-on-hand").clear();
    await page.locator("#inventory-qty-on-hand").fill("5");
    await page.locator("#inventory-qty-needed").clear();
    await page.locator("#inventory-qty-needed").fill("10");

    // Submit the form
    await main.getByRole("button", { name: "Add Item" }).click();

    // After submission, form should collapse and item should appear in table
    // The page reloads via invalidation, so wait for the item to appear
    await expect(main.getByText(`E2E Test Item W${testInfo.workerIndex}`)).toBeVisible({ timeout: 10_000 });

    // Verify category badge shows in the table (not the hidden <option>)
    await expect(main.locator(".badge").filter({ hasText: "Tools" }).first()).toBeVisible();
  });

  // biome-ignore lint/correctness/noUnusedFunctionParameters: testInfo.workerIndex used for worker-scoped row text
  test("edit quantity → value persists after reload", async ({ page, request }, testInfo) => {
    await page.goto("/admin/inventory");

    const main = page.getByRole("main");

    // Find the test item row and its quantity input
    const itemRow = main.locator("tr").filter({ hasText: `E2E Test Item W${testInfo.workerIndex}` });
    await expect(itemRow).toBeVisible({ timeout: 10_000 });

    // Update quantity inline
    const qtyInput = itemRow.locator("input[name='quantity']");
    await qtyInput.clear();
    await qtyInput.fill("15");

    // Click the Save button in the same row
    await itemRow.getByRole("button", { name: "Save" }).click();

    // Reload and verify persistence
    await page.reload();
    await expect(main.getByText(`E2E Test Item W${testInfo.workerIndex}`)).toBeVisible({ timeout: 10_000 });

    const updatedRow = main.locator("tr").filter({ hasText: `E2E Test Item W${testInfo.workerIndex}` });
    const updatedQtyInput = updatedRow.locator("input[name='quantity']");
    await expect(updatedQtyInput).toHaveValue("15");
  });

  test("delete item → removed from table", async ({ page }, testInfo) => {
    await page.goto("/admin/inventory");

    const main = page.getByRole("main");

    // Find the test item row
    const itemRow = main.locator("tr").filter({ hasText: `E2E Test Item W${testInfo.workerIndex}` });
    await expect(itemRow).toBeVisible({ timeout: 10_000 });

    // Click the Delete button in the row
    await itemRow.getByRole("button", { name: "Delete" }).click();

    // Item should disappear from the table after page reloads
    await expect(main.getByText(`E2E Test Item W${testInfo.workerIndex}`)).toBeHidden({ timeout: 10_000 });
  });

  test("smart shopping list page loads with budget overview", async ({ page }) => {
    await page.goto("/admin/inventory/smart-list");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: /Smart Shopping List/ })).toBeVisible();

    // Verify budget overview cards
    await expect(main.getByText("Items to Buy")).toBeVisible();
    await expect(main.getByText("Estimated Total")).toBeVisible();
    await expect(main.getByText("Budget Remaining")).toBeVisible();

    // Verify generator section
    await expect(main.getByRole("heading", { name: "Generate Smart List" })).toBeVisible();

    // Verify items needed table
    await expect(main.getByRole("heading", { name: "Items Needed" })).toBeVisible();
  });
});
