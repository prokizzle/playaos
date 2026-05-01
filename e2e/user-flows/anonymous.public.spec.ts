/**
 * Anonymous (signed-out) user flows.
 *
 * Verifies what unauthenticated users see when navigating the app:
 *   - Public routes (/login, /apply) render normally.
 *   - Protected routes get bounced — by Clerk's middleware to its hosted
 *     sign-in page, OR by our portal layout to /login on portal subdomains.
 *
 * The exact redirect target depends on the host: protected platform routes
 * (/orgs, /dashboard) go through Clerk's hosted UI. Protected portal routes
 * (/admin/*, /member/*) follow the same pattern when accessed without a
 * session.
 */

import { expect, type Page, test } from "@playwright/test";

test.describe("Anonymous User Flows @public", () => {
  test.describe("Public routes are reachable", () => {
    test("/login renders the platform login form", async ({ page }) => {
      await page.goto("/login");
      await expect(page).toHaveURL(/\/login/);
      // New Clerk login form: email + password (no magic link)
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
    // After Clerk migration, unauthenticated access to protected routes
    // redirects to Clerk's hosted Sign-In page (e.g., *.accounts.dev/sign-in)
    // rather than to our local /login. The exact host depends on which Clerk
    // instance the publishable key points at.
    const expectsClerkHostedRedirect = async (page: Page, path: string) => {
      await page.goto(path);
      // Either: redirected to Clerk hosted sign-in, OR to local /login (portal)
      await page.waitForURL(/\/(login|sign-in)(\/|\?|$)/, { timeout: 10_000 });
      const url = page.url();
      expect(url).toMatch(/\/(login|sign-in)/);
    };

    test("/dashboard requires auth", async ({ page }) => {
      await expectsClerkHostedRedirect(page, "/dashboard");
    });

    test("/orgs requires auth", async ({ page }) => {
      await expectsClerkHostedRedirect(page, "/orgs");
    });

    test("/admin/dashboard requires auth", async ({ page }) => {
      await expectsClerkHostedRedirect(page, "/admin/dashboard");
    });

    test("/member/dashboard requires auth", async ({ page }) => {
      await expectsClerkHostedRedirect(page, "/member/dashboard");
    });
  });
});
