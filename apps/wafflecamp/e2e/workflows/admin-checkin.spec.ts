/**
 * Admin Check-In Workflow Tests
 *
 * Verifies check-in search, check in, presence list, and check out flows.
 * Seeds check-in data via Supabase REST API for teardown.
 *
 * Runs serially to avoid presence state conflicts between tests.
 */

import { expect, getUserForWorker, test } from "../fixtures/auth-fixtures";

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

/** Clean up all checkin data for a user */
async function cleanupUserCheckins(request: import("@playwright/test").APIRequestContext, userId: string) {
  await supabaseDelete(request, "checkin_log", `user_id=eq.${userId}`);
}

test.describe("Admin Check-In Workflows @admin", () => {
  test.describe.configure({ mode: "serial" });

  test("search member → check in → appears in presence list", async ({ page, authenticateAs, request }, testInfo) => {
    const member = getUserForWorker("member-complete", testInfo.workerIndex);
    await cleanupUserCheckins(request, member.id);

    await authenticateAs("admin");
    await page.goto("/admin/checkin");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Camp Check-In" })).toBeVisible();

    // Search for the member
    const searchInput = main.getByPlaceholder("Search member by name or email...");
    await expect(searchInput).toBeVisible();
    await searchInput.fill(member.email.split("@")[0]);

    // Click the member in search results
    await main.getByText(member.email).click();

    // Verify member is selected (Change button appears)
    await expect(main.getByRole("button", { name: "Change" })).toBeVisible();

    // Select check-in type (General is default, pick Placement for clarity)
    await main.getByRole("button", { name: "Placement" }).click();

    // Add optional notes
    await main.getByPlaceholder("Notes (optional)").fill("E2E test check-in");

    // Submit check-in — button text is "Check In {firstName}"
    const checkInButton = main.locator("button.btn-primary.btn-lg");
    await checkInButton.click();

    // After check-in, member should appear in presence list with "Out" button
    await expect(main.getByRole("button", { name: "Out" }).first()).toBeVisible({ timeout: 10_000 });

    // Verify the member name appears in the presence list area
    // The presence list shows "In since {time}" for each member
    await expect(main.getByText(/In since/)).toBeVisible();

    // Clean up
    await cleanupUserCheckins(request, member.id);
  });

  test("check out → removed from presence list", async ({ page, authenticateAs, request }, testInfo) => {
    const member = getUserForWorker("member-complete", testInfo.workerIndex);
    await cleanupUserCheckins(request, member.id);

    await authenticateAs("admin");
    await page.goto("/admin/checkin");

    const main = page.getByRole("main");

    // First check in the member via the UI
    const searchInput = main.getByPlaceholder("Search member by name or email...");
    await searchInput.fill(member.email.split("@")[0]);
    await main.getByText(member.email).click();

    const checkInButton = main.locator("button.btn-primary.btn-lg");
    await checkInButton.click();

    // Wait for member to appear in presence list
    await expect(main.getByRole("button", { name: "Out" }).first()).toBeVisible({ timeout: 10_000 });

    // Click the "Out" button to check out
    await main.getByRole("button", { name: "Out" }).first().click();

    // After checkout, the "Out" button should disappear
    // (or if no one is checked in, the empty state message appears)
    await expect(main.getByText("No one is currently checked in")).toBeVisible({ timeout: 10_000 });

    // Clean up
    await cleanupUserCheckins(request, member.id);
  });
});
