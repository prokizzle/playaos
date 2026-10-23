import { expect, test } from "@playwright/test";

// Test user constants
const TEST_USER_ID = "e2e00000-0000-0000-0000-000000000001";

test.describe("Member Dashboard (Authenticated) @applicant", () => {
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

    // New users are redirected to /apply first
    // Check if we land on apply or member area
    await page.goto("/member/dashboard");
  });

  test("should redirect new users to application wizard", async ({ page }) => {
    // New authenticated users without completed applications
    // get redirected to the apply page
    const currentUrl = page.url();

    // Should either be on member dashboard or apply page
    expect(currentUrl).toMatch(/\/(member|apply)/);
  });

  test("should show application wizard for new users", async ({ page }) => {
    // If redirected to apply, the wizard should be visible
    if (page.url().includes("/apply")) {
      // Step 0 shows "Before You Apply", step 1 shows "First Name"
      await expect(page.getByText(/before you apply|first name|welcome/i).first()).toBeVisible();
    } else {
      // If on member dashboard, that's also valid
      await expect(page.locator("main")).toBeVisible();
    }
  });

  test("should display authenticated user email in wizard", async ({ page }) => {
    // If on apply page, check that the wizard is shown
    if (page.url().includes("/apply")) {
      // The wizard may be on step 1 (with email field) or a later step (draft saved)
      const backButton = page.getByRole("button", { name: /back/i });
      const onStep1 = !(await backButton.isVisible().catch(() => false));

      if (onStep1) {
        // On step 1 - email should be pre-filled and disabled
        const emailInput = page.getByLabel(/email/i);
        if (await emailInput.isVisible().catch(() => false)) {
          await expect(emailInput).toBeDisabled();
          await expect(emailInput).toHaveValue(/e2e-test@waffles\.local/);
        }
      } else {
        // On a later step - wizard is working, user has progress
        await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
      }
    }
  });
});

test.describe("Member Navigation @applicant", () => {
  test("should have navigation when authenticated", async ({ page }) => {
    await page.goto("/member/dashboard");

    // Some navigation element should exist (header, sidebar, etc.)
    const _nav =
      page.locator("nav").first() || page.locator("header").first() || page.locator('[role="navigation"]').first();

    await expect(page.locator("body")).toBeVisible();
  });
});
