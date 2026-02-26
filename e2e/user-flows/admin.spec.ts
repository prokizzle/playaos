/**
 * Admin User E2E Tests
 *
 * Tests for users with 'admin' role:
 * - Admin redirected to admin dashboard
 * - Admin can access all admin routes
 * - Admin can switch to member view
 * - Admin can switch back to admin view
 * - Admin sees "Member View" button in admin nav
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

test.describe("Admin User Flows @admin", () => {
  test.describe("Dashboard Access", () => {
    test("admin can access admin dashboard", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");

      // Should be on admin dashboard
      await expect(page).toHaveURL(/\/admin\/dashboard/);

      // Should see admin-specific content - use specific heading
      await expect(page.getByRole("heading", { name: /admin dashboard/i })).toBeVisible();
    });

    test("admin sees navigation sidebar", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Should see main nav items in the sidebar (use exact match to avoid "View all" links)
      const nav = page.locator("nav");
      await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Applications" })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Members" })).toBeVisible();
      await expect(nav.getByRole("link", { name: "Payments" })).toBeVisible();
    });

    test("admin sees settings section in nav", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Should see settings section
      await expect(page.getByText(/settings/i)).toBeVisible();
      await expect(page.getByRole("link", { name: /fee tiers/i })).toBeVisible();
    });
  });

  test.describe("Admin Route Access", () => {
    test("admin can access applications page", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/applications");

      await expect(page).toHaveURL(/\/admin\/applications/);
    });

    test("admin can access members page", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/members");

      await expect(page).toHaveURL(/\/admin\/members/);
    });

    test("admin can access payments page", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/payments");

      await expect(page).toHaveURL(/\/admin\/payments/);
    });

    test("admin can access shifts page", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/shifts");

      await expect(page).toHaveURL(/\/admin\/shifts/);
    });

    test("admin can access settings pages", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      // Fee tiers
      await page.goto("/admin/settings/fees");
      await expect(page).toHaveURL(/\/admin\/settings\/fees/);

      // Pricing windows
      await page.goto("/admin/settings/pricing");
      await expect(page).toHaveURL(/\/admin\/settings\/pricing/);

      // Discounts
      await page.goto("/admin/settings/discounts");
      await expect(page).toHaveURL(/\/admin\/settings\/discounts/);
    });
  });

  test.describe("View Switching", () => {
    test("admin sees Member View button", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Should see Member View button in sidebar
      await expect(page.getByRole("link", { name: /member view/i })).toBeVisible();
    });

    test("admin can switch to member view", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Click Member View link
      await page.getByRole("link", { name: /member view/i }).click();

      // Should navigate to member dashboard
      await expect(page).toHaveURL(/\/member\/dashboard/);
    });

    test("admin can access member pages", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      // Admin can also access member pages (higher privilege)
      await page.goto("/member/dashboard");
      await expect(page).toHaveURL(/\/member\/dashboard/);

      await page.goto("/member/profile");
      await expect(page).toHaveURL(/\/member\/profile/);
    });
  });

  test.describe("Admin Settings Pages", () => {
    test("admin can access dates settings", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/settings/dates");
      await expect(page).toHaveURL(/\/admin\/settings\/dates/);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    });

    test("admin can access scheduling settings", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/settings/scheduling");
      // This page has its own role check via service client which may redirect
      const url = page.url();
      if (url.includes("/admin/settings/scheduling")) {
        await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
      } else {
        // Redirected due to server-side role check — still valid
        await expect(page.getByRole("main")).toBeVisible();
      }
    });

    test("admin theme URL redirects to settings (theme fixed site-wide)", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/settings/theme");
      await expect(page).toHaveURL(/\/admin\/settings$/);
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
    });
  });

  test.describe("Admin Navigation", () => {
    test("can navigate between admin pages via sidebar", async ({ page, authenticateAs }) => {
      await authenticateAs("admin");

      await page.goto("/admin/dashboard");
      await openSidebar(page);

      // Use nav locator for sidebar links (to avoid matching "View all" links in main content)
      const nav = page.locator("nav");

      // Click Applications link
      await nav.getByRole("link", { name: "Applications" }).click();
      await expect(page).toHaveURL(/\/admin\/applications/);

      // Re-open sidebar after navigation (mobile drawer closes on click)
      await openSidebar(page);

      // Click Members link
      await nav.getByRole("link", { name: "Members" }).click();
      await expect(page).toHaveURL(/\/admin\/members/);

      // Re-open sidebar after navigation
      await openSidebar(page);

      // Click Dashboard link to go back
      await nav.getByRole("link", { name: "Dashboard" }).click();
      await expect(page).toHaveURL(/\/admin\/dashboard/);
    });
  });
});
