/**
 * Anonymous (signed-out) user flows.
 *
 * Verifies what unauthenticated users see when navigating the app:
 *   - Public routes (/login, /apply) render normally.
 *   - Protected routes get bounced to the auth app or local login redirect,
 *     depending on the deployment host.
 *
 * The exact redirect target depends on the host and the active auth app
 * configuration.
 */

import { expect, type Page, test } from "@playwright/test";

test.describe("Anonymous User Flows @public", () => {
  test.describe("Public routes are reachable", () => {
    test("/login renders the platform login form", async ({ page }) => {
      await page.goto("/login");
      await expect(page).toHaveURL(/\/login/);
      // Login form: email + password (no magic link)
      await expect(page.locator("#email")).toBeVisible();
      await expect(page.locator("#password")).toBeVisible();
    });

    test("/apply renders the camper application start", async ({ page }) => {
      await page.goto("/apply");
      await expect(page).toHaveURL(/\/apply/);
      await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
    });
  });

  test.describe("Protected routes bounce signed-out users", () => {
    // Unauthenticated access to protected routes redirects to the auth app or
    // local login route. The exact host depends on deployment configuration.
    const expectsAuthRedirect = async (page: Page, path: string) => {
      await page.goto(path);
      await page.waitForURL(/\/(login|sign-in)(\/|\?|$)/, { timeout: 10_000 });
      const url = page.url();
      expect(url).toMatch(/\/(login|sign-in)/);
    };

    test("/dashboard requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, "/dashboard");
    });

    test("/orgs requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, "/orgs");
    });

    test("/admin/dashboard requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, "/admin/dashboard");
    });

    test("/member/dashboard requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, "/member/dashboard");
    });
  });
});
