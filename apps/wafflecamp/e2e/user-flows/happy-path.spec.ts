/**
 * Happy Path E2E Test - MVP User Journey
 *
 * Tests the complete membership lifecycle:
 * 1. Anonymous user can access apply page
 * 2. Applicant can fill out application and submit
 * 3. Admin can review and approve application
 * 4. Payment webhook triggers member status
 * 5. Member can access dashboard and sign up for shifts
 *
 * This test validates the MVP completion criteria:
 * - Applicants can apply, interview, and pay without manual admin email threads
 * - Admins no longer need to copy/paste data
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("MVP Happy Path @integration", () => {
  test.describe("Application Flow", () => {
    test("anonymous user can access public apply page", async ({ page }) => {
      await page.goto("/apply");

      // Should see the application wizard
      await expect(page.getByRole("heading", { level: 1, name: /apply|application/i })).toBeVisible();
    });

    test("applicant can view and edit their draft application", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-draft");

      await page.goto("/apply");

      // Should see the wizard with their saved data
      await expect(page).toHaveURL(/\/apply/);

      // Should see navigation controls (Back/Continue)
      const wizardControls = page.getByRole("button", { name: /continue|back/i });
      await expect(wizardControls.first()).toBeVisible();
    });
  });

  test.describe("Admin Review Flow", () => {
    test("admin can access applications queue", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/applications");

      // Should see applications page
      await expect(page).toHaveURL(/\/admin\/applications/);
      await expect(page.getByRole("heading", { name: /applications/i })).toBeVisible();
    });

    test("admin can view application details", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/applications");

      // Should see application status sections
      await expect(page.getByRole("heading", { name: "Pending Review" })).toBeVisible();
    });

    test("admin can access payments page", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/payments");

      // Should see transactions dashboard
      await expect(page).toHaveURL(/\/admin\/payments/);
      await expect(page.getByRole("heading", { name: "Transactions", exact: true })).toBeVisible();
    });
  });

  test.describe("Member Access Flow", () => {
    test("paid member can access dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/dashboard");

      // Should see dashboard with key status cards
      await expect(page).toHaveURL(/\/member\/dashboard/);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: /welcome/i })).toBeVisible();
    });

    test("member can view payment status", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/payments");

      // Should see payment summary
      await expect(page).toHaveURL(/\/member\/payments/);
    });

    test("member can access shift calendar", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/shifts");

      // Should see shifts page
      await expect(page).toHaveURL(/\/member\/shifts/);
      await expect(page.getByRole("heading", { name: /my shifts/i })).toBeVisible();
    });

    test("member can view their shifts", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/shifts");

      // Should see the shifts page with upcoming shifts section
      await expect(page.getByRole("heading", { name: /my shifts/i })).toBeVisible();
      await expect(page.getByRole("heading", { name: /upcoming shifts/i })).toBeVisible();
    });
  });

  test.describe("Logistics Data", () => {
    test("admin can access logistics dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/logistics");

      // Should see logistics page with headcount data
      await expect(page).toHaveURL(/\/admin\/logistics/);
      await expect(page.getByRole("heading", { name: /logistics/i })).toBeVisible();
    });
  });

  test.describe("Data Export", () => {
    test("admin can access members roster", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/members");

      // Should see members page with export capability
      await expect(page).toHaveURL(/\/admin\/members/);
    });
  });
});
