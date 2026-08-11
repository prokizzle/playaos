/**
 * Admin shell layout smoke — verifies the chrome rendered by the kit's
 * `AdminShellLayout` after the PLA-451 portal migration.
 *
 * Auth: the `@admin` project already loads `e2e/.supabase/admin.json`
 * (e2e-admin@playaos.test). Do not layer `authenticateAs("admin")` —
 * those camp.local fixture users are not part of the CI seed, and a
 * working cookie domain would overwrite the storage-state session.
 */

import { expect, test } from "@playwright/test";

test.describe("Admin shell layout — kit slots @admin", () => {
  test("sidebar renders the Member View link to /member/dashboard", async ({ page }) => {
    await page.goto("/admin");
    // Kit's default Member View label is "Member View"; portal overrides
    // the href to /member/dashboard via memberViewHref.
    const memberViewLink = page.getByRole("link", { name: /member view/i });
    await expect(memberViewLink).toBeVisible();
    await expect(memberViewLink).toHaveAttribute("href", "/member/dashboard");
  });

  test("UserMenu exposes Sign Out in the navbar dropdown", async ({ page }) => {
    await page.goto("/admin");
    // Sign-out moved from sidebarFooter into the kit UserMenu dropdown.
    const menuTrigger = page.locator(".navbar .dropdown button").first();
    await expect(menuTrigger).toBeVisible();
    await menuTrigger.click();
    await expect(page.getByRole("button", { name: /sign[\s-]?out/i })).toBeVisible();
  });

  test("mobile hamburger toggle is present (kit-owned)", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/admin");
    // PLA-452: real <button aria-label="open sidebar">, not a label.
    const hamburger = page.getByRole("button", { name: /open sidebar/i });
    await expect(hamburger).toBeVisible();
  });

  test("page content renders inside <main>", async ({ page }) => {
    await page.goto("/admin");
    // The kit wraps `children` in `<main className="flex-1 p-4 md:p-8">`.
    const main = page.getByRole("main");
    await expect(main).toBeVisible();
  });
});
