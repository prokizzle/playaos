/**
 * Admin login flow — portal subdomain (admin role).
 *
 * Admin signs in on the portal (https://e2e-test-camp.playaos.local) and
 * lands on /admin/dashboard with full admin nav.
 */

import { test } from "./fixtures/clerk-fixtures";
import { expectNoAccessDeniedUI, expectSignedInRedirectsAwayFromLogin } from "./helpers/auth-assertions";

test.describe("Admin login flow @admin", () => {
  test("admin dashboard is reachable when signed in as admin on portal", async ({ page }) => {
    await page.goto("/admin/dashboard");
    await page.waitForLoadState("domcontentloaded");

    test.expect(page.url()).toContain("/admin");
    test.expect(page.url()).not.toMatch(/\/login/);
    await expectNoAccessDeniedUI(page);
  });

  test("/login while signed in redirects away from the form", async ({ page }) => {
    await expectSignedInRedirectsAwayFromLogin(page);
  });

  test("admin can access /admin/* routes (not blocked by role check)", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForLoadState("domcontentloaded");

    test.expect(page.url()).toMatch(/\/admin/);
    test.expect(page.url()).not.toMatch(/\/member/);
  });
});
