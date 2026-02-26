/**
 * Member User E2E Tests
 *
 * Tests for users with 'member' role:
 * - Member goes directly to dashboard (skips /apply)
 * - Incomplete profile shows completion prompt
 * - Complete profile can access full dashboard
 * - Member cannot access admin routes
 * - Feature gating based on profile completion
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Member User Flows @member", () => {
  test.describe("Dashboard Access", () => {
    test("member should access dashboard directly", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      // Go to member dashboard
      await page.goto("/member/dashboard");

      // Should stay on dashboard (not redirect to apply)
      await expect(page).toHaveURL(/\/member\/dashboard/);

      // Should see welcome message with user name - use main content area to avoid nav heading
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: /welcome/i })).toBeVisible();
    });

    test("member should see status cards on dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/dashboard");

      // Should see key status cards on the dashboard
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: "Dues" })).toBeVisible();
      await expect(main.getByRole("heading", { name: "Shifts" })).toBeVisible();
    });

    test("member should see referral link", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/dashboard");

      // Should see referral link section
      await expect(page.getByText(/referral link/i)).toBeVisible();
      await expect(page.getByRole("code")).toBeVisible();
    });
  });

  test.describe("Incomplete Profile", () => {
    test("incomplete member can still access dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("member-incomplete");

      await page.goto("/member/dashboard");

      // Should be on dashboard
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });

    test("incomplete member can access profile page", async ({ page, authenticateAs }) => {
      await authenticateAs("member-incomplete");

      await page.goto("/member/profile");

      // Should be on profile page
      await expect(page).toHaveURL(/\/member\/profile/);
    });
  });

  test.describe("Complete Profile", () => {
    test("complete member sees full dashboard features", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/dashboard");

      // Should see all dashboard sections
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: "Dues" })).toBeVisible();
      await expect(main.getByRole("heading", { name: "Shifts" })).toBeVisible();
    });

    test("complete member can navigate to shifts", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/member/dashboard");

      // Click view shifts link - use force click in case of mobile overlay issues
      const shiftsLink = page.getByRole("link", { name: /view shifts/i });
      await shiftsLink.scrollIntoViewIfNeeded();
      await shiftsLink.click({ force: true });

      // Should navigate to shifts page
      await expect(page).toHaveURL(/\/member\/shifts/);
    });
  });

  test.describe("Route Protection", () => {
    test("member cannot access admin dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/admin/dashboard");

      // Should redirect to member dashboard (not admin)
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });

    test("member cannot access admin members page", async ({ page, authenticateAs }) => {
      await authenticateAs("member-incomplete");

      await page.goto("/admin/members");

      // Should redirect to member dashboard
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });

    test("member cannot access admin applications", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      await page.goto("/admin/applications");

      // Should redirect to member dashboard
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });
  });

  test.describe("Member Navigation", () => {
    test("can navigate between member pages", async ({ page, authenticateAs }) => {
      await authenticateAs("member-complete");

      // Start at dashboard
      await page.goto("/member/dashboard");
      await expect(page).toHaveURL(/\/member\/dashboard/);

      // Navigate to profile
      await page.goto("/member/profile");
      await expect(page).toHaveURL(/\/member\/profile/);

      // Navigate to documents
      await page.goto("/member/documents");
      await expect(page).toHaveURL(/\/member\/documents/);

      // Navigate to shifts
      await page.goto("/member/shifts");
      await expect(page).toHaveURL(/\/member\/shifts/);
    });
  });
});
