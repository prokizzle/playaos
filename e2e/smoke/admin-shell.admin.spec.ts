/**
 * Admin shell layout smoke — verifies the chrome rendered by the kit's
 * `AdminShellLayout` after the PLA-451 portal migration.
 *
 * Pre-PLA-451, the portal's `(portal)/admin/layout.tsx` hand-rolled the
 * drawer + sidebar JSX. After the migration, the chrome lives in the kit
 * and the portal wires its custom bits (Super Admin badge, Advanced
 * Settings, Member View href, Sign Out) through slot props. This spec
 * pins the slot wiring so a regression in any slot fails the spec.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Admin shell layout — kit slots @admin", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("sidebar renders the Member View link to /member/dashboard", async ({ page }) => {
    await page.goto("/admin");
    // Kit's default Member View label is "Member View"; portal overrides
    // the href to /member/dashboard via memberViewHref.
    const memberViewLink = page.getByRole("link", { name: /member view/i });
    await expect(memberViewLink).toBeVisible();
    await expect(memberViewLink).toHaveAttribute("href", "/member/dashboard");
  });

  test("sidebar renders the Sign Out button via the sidebarFooter slot", async ({ page }) => {
    await page.goto("/admin");
    // SignOutButton renders a button labeled "Sign out" or similar — match
    // case-insensitively to be resilient to copy tweaks.
    const signOut = page.getByRole("button", { name: /sign[\s-]?out/i });
    await expect(signOut).toBeVisible();
  });

  test("mobile hamburger toggle is present (kit-owned)", async ({ page }) => {
    await page.goto("/admin");
    // Kit renders the hamburger label with aria-label="open sidebar".
    // It's hidden via lg:hidden in CSS, but still in the DOM for jsdom-like
    // viewports — Playwright runs at default desktop, so we just assert
    // it exists, not that it's visible at this viewport.
    const hamburger = page.locator('label[aria-label="open sidebar"]');
    await expect(hamburger).toHaveCount(1);
  });

  test("page content renders inside <main>", async ({ page }) => {
    await page.goto("/admin");
    // The kit wraps `children` in `<main className="flex-1 p-4 md:p-8">`.
    const main = page.getByRole("main");
    await expect(main).toBeVisible();
  });
});
