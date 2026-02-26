/**
 * Member Core Route Smoke Tests
 *
 * Verifies that core member pages load for authenticated members.
 * All heading assertions are scoped to main content to avoid matching sidebar h1.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Member Core Pages @member", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-complete");
  });

  test("payments page loads", async ({ page }) => {
    await page.goto("/member/payments");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("pay-dues page loads", async ({ page }) => {
    await page.goto("/member/pay-dues");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("shelter page loads", async ({ page }) => {
    await page.goto("/member/shelter");
    await expect(page.getByRole("main").getByRole("heading", { name: "Shelter", exact: true })).toBeVisible();
  });

  test("directory page loads", async ({ page }) => {
    await page.goto("/member/directory");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("referrals page loads", async ({ page }) => {
    await page.goto("/member/referrals");
    await expect(page.getByRole("main").getByRole("heading", { name: "Referrals", exact: true })).toBeVisible();
  });

  test("documents page loads", async ({ page }) => {
    await page.goto("/member/documents");
    await expect(page.getByRole("main").getByRole("heading", { name: "Documents", exact: true })).toBeVisible();
  });

  test("settings page loads", async ({ page }) => {
    await page.goto("/member/settings");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("theme URL redirects to member settings (theme fixed site-wide)", async ({ page }) => {
    await page.goto("/member/settings/theme");
    await expect(page).toHaveURL(/\/member\/settings$/);
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("packing page loads", async ({ page }) => {
    await page.goto("/member/packing");
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("preferences page loads", async ({ page }) => {
    await page.goto("/member/settings/preferences");
    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();
  });

  test("pay-rv-fees page loads", async ({ page }) => {
    await page.goto("/member/pay-rv-fees");
    await expect(page.getByRole("main").getByRole("heading", { name: /pay rv placement fee/i })).toBeVisible();
  });

  test("pay-rv-fees shows RV status", async ({ page }) => {
    await page.goto("/member/pay-rv-fees");
    const main = page.getByRole("main");
    // Member may or may not have an RV — check for either state
    const hasNoRvAlert = await main
      .getByText(/no rv registered/i)
      .isVisible()
      .catch(() => false);
    const hasRvContent = await main
      .getByText(/what your rv fee covers/i)
      .isVisible()
      .catch(() => false);
    const hasPaidAlert = await main
      .getByText(/rv placement fee is paid/i)
      .isVisible()
      .catch(() => false);
    expect(hasNoRvAlert || hasRvContent || hasPaidAlert).toBe(true);
  });
});
