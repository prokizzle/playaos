/**
 * Super Admin User E2E Tests
 *
 * Tests for admin users with 'super_admin' in admin_roles:
 * - Super admin has all admin access
 * - Super admin sees advanced settings link
 * - Super admin can access /admin/settings (system config page)
 * - Super admin can manage other admin roles
 */

import { expect, test } from "../fixtures/auth-fixtures";

/** Open sidebar drawer on mobile viewports (no-op on desktop where sidebar is always visible) */
async function openSidebar(page: import("@playwright/test").Page) {
  const toggle = page.getByLabel("open sidebar").first();
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click({ force: true });
    await page.locator("nav").waitFor({ state: "visible" });
  }
}

test.describe("Super Admin User Flows @super-admin", () => {
  test.describe("Admin Access", () => {
    test("super admin can access admin dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");

      // Should be on admin dashboard
      await expect(page).toHaveURL(/\/admin\/dashboard/);
    });

    test("super admin has all standard admin access", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      // Can access applications
      await page.goto("/admin/applications");
      await expect(page).toHaveURL(/\/admin\/applications/);

      // Can access members
      await page.goto("/admin/members");
      await expect(page).toHaveURL(/\/admin\/members/);

      // Can access payments
      await page.goto("/admin/payments");
      await expect(page).toHaveURL(/\/admin\/payments/);

      // Can access standard settings
      await page.goto("/admin/settings/fees");
      await expect(page).toHaveURL(/\/admin\/settings\/fees/);
    });
  });

  test.describe("Advanced Settings Access", () => {
    test("super admin sees advanced settings link in sidebar", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Should see Advanced Settings link (only visible to admins with super_admin admin_role)
      await expect(page.getByRole("link", { name: /advanced settings/i })).toBeVisible();
    });

    test("super admin can access advanced settings page", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/settings");

      // Should be on the advanced settings page
      await expect(page).toHaveURL(/\/admin\/settings/);

      // Should see super admin specific content - use heading role for uniqueness
      await expect(page.getByRole("heading", { name: /advanced settings/i })).toBeVisible();
    });

    test("super admin can navigate to advanced settings from sidebar", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Click Advanced Settings link
      await page.getByRole("link", { name: /advanced settings/i }).click();

      // Should navigate to advanced settings page
      await expect(page).toHaveURL(/\/admin\/settings/);
    });
  });

  test.describe("Role Indicator", () => {
    test("super admin sees role indicator in header", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");

      // Should see super admin indicator or badge
      const pageContent = await page.content();
      const hasRoleIndicator =
        pageContent.toLowerCase().includes("super admin") || pageContent.toLowerCase().includes("super_admin");

      expect(hasRoleIndicator).toBeTruthy();
    });
  });

  test.describe("View Switching", () => {
    test("super admin can switch to member view", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Click Member View link
      await page.getByRole("link", { name: /member view/i }).click();

      // Should navigate to member dashboard
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });

    test("super admin can access all member pages", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      // Super admin has access to member pages too
      await page.goto("/member/dashboard");
      await expect(page).toHaveURL(/\/member\/dashboard/);

      await page.goto("/member/profile");
      await expect(page).toHaveURL(/\/member\/profile/);

      await page.goto("/member/shifts");
      await expect(page).toHaveURL(/\/member\/shifts/);
    });
  });

  test.describe("Privilege Comparison", () => {
    test("super admin has higher privilege than regular admin", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Super admin should see Advanced Settings (regular admin does not)
      await expect(page.getByRole("link", { name: /advanced settings/i })).toBeVisible();
    });
  });
});
