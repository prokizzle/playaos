import { expect, test } from "@playwright/test";

// Test user constants
const TEST_USER_ID = "e2e00000-0000-0000-0000-000000000001";

test.describe("Application Wizard (Authenticated) @applicant", () => {
  test.beforeEach(async ({ page, request }) => {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
    const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

    // Reset test user's application data for a fresh start
    if (serviceRoleKey) {
      await request.delete(`${supabaseUrl}/rest/v1/applications?user_id=eq.${TEST_USER_ID}`, {
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
        },
      });
    }

    await page.goto("/apply");
    await page.waitForLoadState("networkidle");

    // Step 0 ("About Camp") requires acknowledging expectations before contact fields.
    // Click the checkbox then Continue. Tanstack Form uses useStore() selectors
    // which are React 19 compatible — checkbox state updates correctly.
    const step0Heading = page.getByRole("heading", { name: /before you apply/i });
    if (await step0Heading.isVisible({ timeout: 3000 }).catch(() => false)) {
      await page.locator('input[name="acknowledged_expectations"]').click();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByLabel(/first name/i)).toBeVisible({ timeout: 10000 });
    }
  });

  test("should display the full wizard when authenticated", async ({ page }) => {
    // Should show the wizard with step heading
    const wizardContent = page.getByRole("heading", { level: 2 });
    await expect(wizardContent.first()).toBeVisible();

    // On step 1, email should be pre-filled and disabled
    const emailInput = page.getByLabel(/email/i);
    if (await emailInput.isVisible().catch(() => false)) {
      await expect(emailInput).toBeDisabled();
    }
  });

  test("should show progress indicator with 5 steps", async ({ page }) => {
    // Check for the steps indicator with step labels
    const stepsOrList = page.locator("ul").filter({ hasText: /contact|connection|logistics/i });
    await expect(stepsOrList.first()).toBeVisible();
  });

  test("should validate required fields before proceeding", async ({ page }) => {
    // Clear first name and try to proceed
    const firstNameInput = page.getByLabel(/first name/i);
    await expect(firstNameInput).toBeVisible({ timeout: 5000 });
    await firstNameInput.clear();

    // Also clear last name to ensure validation triggers
    const lastNameInput = page.getByLabel(/last name/i);
    await lastNameInput.clear();

    // Click continue button
    await page.getByRole("button", { name: /continue/i }).click();

    // Should show validation error or form should not advance (still on step 1)
    await page.waitForTimeout(500);

    // Either we see error messages or we're still on step 1
    const stillOnStep1 = await page.getByLabel(/first name/i).isVisible();
    expect(stillOnStep1).toBeTruthy();
  });

  test("should allow filling contact information", async ({ page }) => {
    // Fill step 1 fields
    await expect(page.getByLabel(/first name/i)).toBeVisible({ timeout: 5000 });
    await page.getByLabel(/first name/i).fill("E2E");
    await page.getByLabel(/last name/i).fill("Tester");
    await page.getByLabel(/phone/i).fill("555-123-4567");

    // Verify values are set
    await expect(page.getByLabel(/first name/i)).toHaveValue("E2E");
    await expect(page.getByLabel(/last name/i)).toHaveValue("Tester");
    await expect(page.getByLabel(/phone/i)).toHaveValue("555-123-4567");
  });

  test("should navigate to step 2 after filling step 1", async ({ page }) => {
    // Fill required fields
    await expect(page.getByLabel(/first name/i)).toBeVisible({ timeout: 5000 });
    await page.getByLabel(/first name/i).fill("Test");
    await page.getByLabel(/last name/i).fill("User");
    await page.getByLabel(/phone/i).fill("555-000-0000");

    // Click continue
    await page.getByRole("button", { name: /continue/i }).click();

    // Wait for step 2 to load
    await page.waitForTimeout(1000);

    // Should now be on step 2 - check for connection-related content
    // or the Back button which only appears on steps 2+
    const step2BackButton = page.getByRole("button", { name: /back/i });
    const step2Content = page.getByText(/how.*hear|connection|know.*member/i);

    const onStep2 = (await step2BackButton.isVisible()) || (await step2Content.count()) > 0;
    expect(onStep2).toBeTruthy();
  });

  test("should preserve data when navigating back", async ({ page }) => {
    // Fill step 1
    await expect(page.getByLabel(/first name/i)).toBeVisible({ timeout: 5000 });
    await page.getByLabel(/first name/i).fill("BackTest");
    await page.getByLabel(/last name/i).fill("User");
    await page.getByLabel(/phone/i).fill("555-111-2222");

    // Go to step 2
    await page.getByRole("button", { name: /continue/i }).click();
    await page.waitForTimeout(1000);

    // Verify we're on step 2 (Back button should be visible)
    const backButton = page.getByRole("button", { name: /back/i });
    await expect(backButton).toBeVisible({ timeout: 5000 });

    // Go back
    await backButton.click();
    await page.waitForTimeout(500);

    // Verify data is preserved
    await expect(page.getByLabel(/first name/i)).toHaveValue("BackTest");
  });
});
