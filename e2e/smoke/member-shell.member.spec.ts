/**
 * Member shell layout smoke — verifies the chrome rendered by the kit's
 * `MemberShellLayout` after the PLA-453 portal migration.
 *
 * Pre-PLA-453, the portal's `(portal)/member/layout.tsx` hand-rolled the
 * drawer + sidebar JSX. After the migration, the chrome lives in the kit
 * and the portal wires its bits (logo, UserMenu, MemberNav, conditional
 * Admin Panel link) through slot props. This spec pins the slot wiring
 * so a regression in any slot fails the spec.
 *
 * Auth: the `@member` project already loads `e2e/.supabase/member.json`
 * (e2e-member@playaos.test). Do not layer `authenticateAs("member-complete")`
 * here — those camp.local fixture users are not part of the CI seed.
 */

import { expect, test } from "@playwright/test";

test.describe.configure({ mode: "serial" });

test.describe("Member shell layout — kit slots @member", () => {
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

  test("gate shell hides sidebar nav when attendance gate is shown", async ({ page, request }) => {
    // Seed marks e2e-member attending so shell chrome tests pass. Clear
    // attendance for this serial test, then restore so later suites stay green.
    const supabaseUrl = (process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
    const serviceKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
    test.skip(!supabaseUrl || !serviceKey, "Service role required to clear attendance for gate shell");

    const headers = {
      apikey: serviceKey as string,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    };

    const profileRes = await request.get(`${supabaseUrl}/rest/v1/profiles?email=eq.e2e-member@playaos.test&select=id`, {
      headers,
    });
    expect(profileRes.ok()).toBeTruthy();
    const profiles = (await profileRes.json()) as Array<{ id: string }>;
    expect(profiles[0]?.id).toBeTruthy();
    const profileId = profiles[0].id;
    // Seed uses UTC calendar year for the active camp year — scope the PATCH
    // so we don't clear attendance on every year row for this profile.
    const campYear = new Date().getUTCFullYear();
    const mcyFilter = `user_id=eq.${profileId}&year=eq.${campYear}`;

    const clearRes = await request.patch(`${supabaseUrl}/rest/v1/member_camp_years?${mcyFilter}`, {
      headers,
      data: { attendance_response: null },
    });
    expect(clearRes.ok()).toBeTruthy();

    try {
      await page.goto("/member/dashboard");

      // Attendance gate should be visible (the h1 text from AttendanceGate)
      await expect(page.getByRole("heading", { name: /welcome back/i })).toBeVisible();

      // GateShellLayout root must be present — confirms the gate shell rendered, not MemberShellLayout
      await expect(page.locator('[data-testid="gate-shell"]')).toBeVisible();

      // No sidebar nav in the DOM at all — GateShellLayout omits the drawer entirely
      await expect(page.locator(".drawer-side")).not.toBeAttached();

      // UserMenu should still be present in the navbar
      await expect(page.locator(".navbar .dropdown button").first()).toBeVisible();
    } finally {
      const restoreRes = await request.patch(`${supabaseUrl}/rest/v1/member_camp_years?${mcyFilter}`, {
        headers,
        data: { attendance_response: "attending" },
      });
      expect(restoreRes.ok()).toBeTruthy();
    }
  });
});
