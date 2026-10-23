/**
 * Admin Authorization E2E Tests
 *
 * Tests the CASL authorization boundary between:
 * - Regular admin (role=admin, no super_admin admin_role)
 * - Super admin (role=admin, admin_roles includes super_admin)
 */

import { expect, test } from "../fixtures/auth-fixtures";

/** Open sidebar drawer on mobile viewports */
async function openSidebar(page: import("@playwright/test").Page) {
  const toggle = page.getByLabel("open sidebar").first();
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click({ force: true });
    await page.locator("nav").waitFor({ state: "visible" });
  }
}

test.describe("Admin Authorization @admin-auth", () => {
  test.describe("Regular admin access boundaries", () => {
    test("regular admin can access standard admin pages", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await expect(page).toHaveURL(/\/admin\/dashboard/);

      await page.goto("/admin/members");
      await expect(page).toHaveURL(/\/admin\/members/);

      await page.goto("/admin/applications");
      await expect(page).toHaveURL(/\/admin\/applications/);
    });

    test("regular admin does NOT see Advanced Settings link", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Should NOT see Advanced Settings link
      await expect(page.getByRole("link", { name: /advanced settings/i })).not.toBeVisible();
    });

    test("regular admin does NOT see Super Admin badge", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");

      // Should NOT see Super Admin badge
      const pageContent = await page.content();
      expect(pageContent.toLowerCase()).not.toContain("super admin");
    });
  });

  test.describe("Super admin access (via admin_roles)", () => {
    test("super admin sees Advanced Settings link", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      await expect(page.getByRole("link", { name: /advanced settings/i })).toBeVisible();
    });

    test("super admin sees Super Admin badge", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/dashboard");

      // Should see Super Admin badge/indicator
      const pageContent = await page.content();
      const hasBadge =
        pageContent.toLowerCase().includes("super admin") || pageContent.toLowerCase().includes("super_admin");
      expect(hasBadge).toBeTruthy();
    });

    test("super admin can access advanced settings page", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/settings");
      await expect(page).toHaveURL(/\/admin\/settings/);
      await expect(page.getByRole("heading", { name: /advanced settings/i })).toBeVisible();
    });

    test("super admin can access cron settings page", async ({ page, authenticateAs }) => {
      await authenticateAs("super-admin");

      await page.goto("/admin/settings/cron");
      await expect(page).toHaveURL(/\/admin\/settings\/cron/);
    });
  });

  test.describe("Profile editor role dropdown", () => {
    test("admin profile editor does not show super_admin in role dropdown", async ({
      page,
      authenticateAs,
    }, workerInfo) => {
      await authenticateAs("super-admin");

      // Navigate directly to the member-complete user's profile
      const workerHex = workerInfo.workerIndex.toString().padStart(4, "0");
      const memberCompleteId = `e2e00000-0000-0000-${workerHex}-000000000005`;
      await page.goto(`/admin/members/${memberCompleteId}`);

      // Assert the role dropdown is visible
      const roleSelect = page.locator("#admin-role");
      await expect(roleSelect).toBeVisible();

      // Verify role options
      const options = await roleSelect.locator("option").allTextContents();
      // Should not contain "Super Admin" as a role option
      expect(options.map((o) => o.toLowerCase())).not.toContain("super admin");
      // Should contain standard roles
      expect(options.map((o) => o.toLowerCase())).toContain("admin");
      expect(options.map((o) => o.toLowerCase())).toContain("member");
      expect(options.map((o) => o.toLowerCase())).toContain("applicant");
    });
  });
});
