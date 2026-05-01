/**
 * Owner login flow — platform host (super_admin role).
 *
 * After sign-in, an owner visiting the platform host should land on the
 * platform dashboard (or org picker). Visiting /login while signed in
 * server-side redirects away from the form.
 */

import { test } from "./fixtures/clerk-fixtures";
import { expectNoAccessDeniedUI, expectSignedInRedirectsAwayFromLogin } from "./helpers/auth-assertions";

test.describe("Owner login flow @owner", () => {
  test("dashboard is reachable when signed in as owner", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForLoadState("domcontentloaded");

    test.expect(page.url()).toMatch(/\/(dashboard|orgs)(\/|$|\?)/);
    test.expect(page.url()).not.toMatch(/\/login/);
    await expectNoAccessDeniedUI(page);
  });

  test("/login while signed in redirects away from the form (server-side)", async ({ page }) => {
    await expectSignedInRedirectsAwayFromLogin(page);
  });

  test("can access /orgs (org picker) as platform owner", async ({ page }) => {
    await page.goto("/orgs");
    await page.waitForLoadState("domcontentloaded");

    test.expect(page.url()).toContain("/orgs");
    test.expect(page.url()).not.toMatch(/\/login/);
  });
});
