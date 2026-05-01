/**
 * Member login flow — portal subdomain (member role).
 *
 * Member signs in on the portal and lands on /member/dashboard.
 * Members are redirected to /member/dashboard if they hit /admin/dashboard.
 */

import { test } from "./fixtures/clerk-fixtures";
import { expectNoAccessDeniedUI, expectSignedInRedirectsAwayFromLogin } from "./helpers/auth-assertions";

test.describe("Member login flow @member", () => {
  test("member dashboard is reachable when signed in as member on portal", async ({ page }) => {
    await page.goto("/member/dashboard");
    await page.waitForLoadState("domcontentloaded");

    test.expect(page.url()).toContain("/member");
    test.expect(page.url()).not.toMatch(/\/login/);
    await expectNoAccessDeniedUI(page);
  });

  test("/login while signed in redirects away from the form", async ({ page }) => {
    await expectSignedInRedirectsAwayFromLogin(page);
  });

  test("member is redirected from /admin/dashboard to /member/dashboard", async ({ page }) => {
    await page.goto("/admin/dashboard");
    // Server-side redirect via admin layout's role check should land us on
    // /member/dashboard. waitForURL fails fast if we stay on /admin.
    await page.waitForURL(/\/member\/dashboard/, { timeout: 10_000 });
    test.expect(page.url()).toMatch(/\/member\/dashboard/);
  });
});
