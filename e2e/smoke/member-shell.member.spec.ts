/**
 * Member shell layout smoke — verifies the chrome rendered by the kit's
 * `MemberShellLayout` after the PLA-453 portal migration.
 *
 * Pre-PLA-453, the portal's `(portal)/member/layout.tsx` hand-rolled the
 * drawer + sidebar JSX. After the migration, the chrome lives in the kit
 * and the portal wires its bits (logo, UserMenu, MemberNav, conditional
 * Admin Panel link) through slot props. This spec pins the slot wiring
 * so a regression in any slot fails the spec.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Member shell layout — kit slots @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    // `member-complete` matches what the other member-* specs use; the
    // member shell needs an onboarded profile to render the dashboard.
    await authenticateAs("member-complete");
  });

  test("page content renders inside <main>", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    await expect(main).toBeVisible();
  });

  test("sidebar nav renders (MemberNav slot)", async ({ page }) => {
    await page.goto("/member/dashboard");
    // Scope to `.drawer-side` (the kit's sidebar container) so we
    // assert the SIDEBAR's nav specifically, not the top navbar's
    // role=navigation. `.first()` would be ambiguous if the page
    // gains another navigation later.
    const nav = page.locator(".drawer-side").getByRole("navigation");
    await expect(nav).toBeVisible();
  });

  test("mobile hamburger renders as a real button (DrawerHamburger) at mobile viewport", async ({ page }) => {
    // The hamburger is `lg:hidden` (display:none ≥ lg breakpoint), so
    // Playwright's role-locators exclude it on the default desktop
    // viewport. Set a mobile viewport so it renders into the
    // accessibility tree.
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/member/dashboard");

    // PLA-452 swapped the label-as-button pattern for a real <button>.
    const hamburger = page.getByRole("button", { name: /open sidebar/i });
    await expect(hamburger).toBeVisible();
  });

  test("UserMenu renders in the navbar (userMenuSlot)", async ({ page }) => {
    await page.goto("/member/dashboard");
    // UserMenu uses DaisyUI's dropdown pattern — the trigger is a
    // `<button>` inside `.navbar .dropdown`. Scope to the dropdown
    // (vs counting all navbar buttons) so a future persistent navbar
    // control (notifications, help, etc.) doesn't fail this spec.
    const userMenuTrigger = page.locator(".navbar .dropdown button").first();
    await expect(userMenuTrigger).toBeVisible();
    await userMenuTrigger.click();
    // Sign out is a stable item in UserMenu's dropdown — proves the
    // slot is wired AND the UserMenu component works inside the kit
    // shell.
    await expect(
      page.getByRole("menuitem", { name: /sign out/i }).or(page.getByRole("button", { name: /sign out/i })),
    ).toBeVisible();
  });

  test("gate shell hides sidebar nav when attendance gate is shown", async ({ page, authenticateAs }) => {
    // Authenticate as a member who has not answered attendance
    await authenticateAs("member-no-onboarding");
    await page.goto("/member/dashboard");

    // Attendance gate should be visible (the h1 text from AttendanceGate)
    await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

    // GateShellLayout root must be present — confirms the gate shell rendered, not MemberShellLayout
    await expect(page.locator('[data-testid="gate-shell"]')).toBeVisible();

    // No sidebar nav in the DOM at all — GateShellLayout omits the drawer entirely
    await expect(page.locator(".drawer-side")).not.toBeAttached();

    // UserMenu should still be present in the navbar
    await expect(page.locator(".navbar .dropdown button").first()).toBeVisible();
  });
});
