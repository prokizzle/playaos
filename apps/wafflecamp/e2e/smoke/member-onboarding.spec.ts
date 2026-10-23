/**
 * Member Onboarding Gate Smoke Tests
 *
 * Verifies the sequential gate sequence rendered in member/layout.tsx:
 *   1. Password gate — shown when onboarding_password_done != true (non-applicants)
 *   2. Attendance gate — shown when no attendance_response yet
 *   3. Document signing gate — shown when unsigned e-signable required docs exist
 *   4. Profile gate — shown when required profile fields are missing
 *   5. Shelter wizard — shown when no confirmed shelter and shelter_wizard_done != true
 *
 * Fixture accounts used:
 *   - "member-incomplete" (slot 4): role=member, no profile data, no onboarding flags set
 *                                    → lands on password gate
 *   - "member-complete" (slot 5): fully onboarded (password done, attending, profile complete,
 *                                  shelter wizard done) → bypasses all gates, sees dashboard
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Onboarding gates — password gate @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-incomplete");
  });

  test("member-incomplete sees the password gate heading", async ({ page }) => {
    await page.goto("/member/dashboard");
    await expect(page.getByRole("main").getByRole("heading", { name: "Set a Password", exact: true })).toBeVisible();
  });

  test("password gate shows set-password form fields", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    await expect(main.getByLabel("Password", { exact: true })).toBeVisible();
    await expect(main.getByLabel("Confirm Password")).toBeVisible();
    await expect(main.getByRole("button", { name: "Set Password", exact: true })).toBeVisible();
  });

  test("password gate has skip option", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    await expect(main.getByRole("button", { name: /skip for now/i })).toBeVisible();
  });

  test("navigating to other member pages also shows password gate", async ({ page }) => {
    await page.goto("/member/settings");
    await expect(page.getByRole("main").getByRole("heading", { name: "Set a Password", exact: true })).toBeVisible();
  });
});

test.describe("Onboarding gates — fully onboarded member sees dashboard @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-complete");
  });

  test("member-complete bypasses all gates and sees dashboard", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    // Dashboard renders a "Welcome back" h1 — no gate heading should be present
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    const heading = await main.getByRole("heading", { level: 1 }).textContent();
    expect(heading).toMatch(/welcome back/i);
  });

  test("member-complete does not see password gate", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    // Confirm dashboard loaded before asserting gate is absent
    await expect(main.getByRole("heading", { name: "Welcome back, Complete!", exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Set a Password", exact: true })).not.toBeVisible();
  });

  test("member-complete does not see attendance gate", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    // Confirm dashboard loaded — the attendance gate reuses "Welcome back" but adds a prompt
    await expect(main.getByRole("heading", { name: "Welcome back, Complete!", exact: true })).toBeVisible();
    await expect(main.getByText(/are you joining us for Waffles & House/i)).not.toBeVisible();
  });

  test("member-complete does not see shelter wizard on dashboard", async ({ page }) => {
    await page.goto("/member/dashboard");
    const main = page.getByRole("main");
    // Confirm dashboard loaded before asserting gate is absent
    await expect(main.getByRole("heading", { name: "Welcome back, Complete!", exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Your Shelter", exact: true })).not.toBeVisible();
  });
});

test.describe("Onboarding gate — skipped / fixture-gated scenarios @member", () => {
  test.skip("attendance gate renders after password gate skipped", async ({ page }) => {
    expect(page).toBeTruthy();
    // Requires observing state change after skip — needs the member-incomplete account's
    // password gate to be followed by the attendance gate. Currently blocked by needing
    // to reset the fixture account state between tests.
  });

  test.skip("skipping password gate advances to attendance gate", async ({ page }) => {
    expect(page).toBeTruthy();
    // Requires observing state change after skip — needs the member-incomplete account's
    // password gate to be followed by the attendance gate. Currently blocked by needing
    // to reset the fixture account state between tests.
  });

  test.skip("shelter wizard renders when only shelter step remains", async ({ page }) => {
    expect(page).toBeTruthy();
    // Requires a fixture account with password/attendance/docs/profile done but shelter_wizard_done=false.
    // Add a 'member-shelter-only' account to e2e/fixtures/seed.sql to enable this test.
  });
});
