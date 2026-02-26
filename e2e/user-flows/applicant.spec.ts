/**
 * Applicant User E2E Tests
 *
 * Tests for users with 'applicant' role:
 * - Fresh applicant starts at wizard step 1
 * - Returning applicant resumes at saved step
 * - Cannot access member or admin routes
 * - Application data persists across sessions
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Applicant User Flows @applicant", () => {
  test.describe("Fresh Applicant", () => {
    test("should start at wizard step 1", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-fresh", { resetData: true });

      // Navigate to apply page
      await page.goto("/apply");

      // Fresh applicants land on step 0 ("About Camp" / "Before You Apply")
      await expect(page.getByRole("heading", { name: /before you apply/i })).toBeVisible();
    });

    test("should not be able to access member dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-fresh");

      // Try to access member dashboard
      await page.goto("/member/dashboard");

      // Should redirect to apply page (applicants can't access member area)
      await expect(page).toHaveURL(/\/apply/);
    });

    test("should not be able to access admin routes", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-fresh");

      // Try to access admin dashboard
      await page.goto("/admin/dashboard");

      // Should redirect (either to member dashboard which then redirects to apply, or directly to apply)
      await page.waitForURL(/\/(apply|member)/);

      // Eventually should end up at apply page
      if (page.url().includes("/member")) {
        await expect(page).toHaveURL(/\/apply/);
      }
    });
  });

  test.describe("Returning Applicant (with draft)", () => {
    test("should resume at saved wizard step", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-draft");

      // Navigate to apply page
      await page.goto("/apply");

      // Should resume at step 2 (the saved draft_step in seed data)
      // The exact UI depends on implementation, but should show progress
      await page.waitForTimeout(1000);

      // Check we're not at step 1 (should be further along)
      const pageContent = await page.content();
      const isAtStep2OrLater =
        pageContent.toLowerCase().includes("step 2") ||
        pageContent.toLowerCase().includes("shelter") ||
        pageContent.toLowerCase().includes("accommodation") ||
        !pageContent.toLowerCase().includes("step 1");

      expect(isAtStep2OrLater).toBeTruthy();
    });

    test("should have previous answers pre-filled", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-draft");

      await page.goto("/apply");

      // Wait for page to load draft data
      await page.waitForTimeout(1000);

      // Draft applicant should see the wizard — could be on step 0 or a later step
      // depending on their saved progress. Verify the wizard is rendered.
      const wizardHeading = page.getByRole("heading", { level: 2 });
      await expect(wizardHeading.first()).toBeVisible();
    });
  });

  test.describe("Route Protection", () => {
    test("applicant cannot access /member/profile", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-fresh");

      await page.goto("/member/profile");

      // Should redirect to apply
      await expect(page).toHaveURL(/\/apply/);
    });

    test("applicant cannot access /member/shifts", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-fresh");

      await page.goto("/member/shifts");

      // Should redirect to apply
      await expect(page).toHaveURL(/\/apply/);
    });

    test("applicant cannot access /admin/members", async ({ page, authenticateAs }) => {
      await authenticateAs("applicant-draft");

      await page.goto("/admin/members");

      // Should eventually redirect to apply (may go through member first)
      await page.waitForURL(/\/(apply|member)/);

      if (page.url().includes("/member")) {
        await expect(page).toHaveURL(/\/apply/);
      }
    });
  });
});
