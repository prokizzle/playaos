/**
 * Anonymous (signed-out) user flows.
 *
 * Verifies what unauthenticated users see when navigating the extracted apps:
 *   - Auth app /login and portal /apply render.
 *   - Protected platform/portal routes bounce to login/sign-in.
 */

import { expect, type Page, test } from "@playwright/test";

import { AUTH_BASE_URL, PLATFORM_BASE_URL, PORTAL_BASE_URL } from "../config";

test.describe("Anonymous User Flows @public", () => {
  test.describe("Public routes are reachable", () => {
    test("/login renders the auth app login form", async ({ page }) => {
      await page.goto(`${AUTH_BASE_URL}/login`);
      await expect(page).toHaveURL(/\/login/);
      await expect(page.locator("#email")).toBeVisible();
      await expect(page.locator("#password")).toBeVisible();
    });

    test("/apply renders the camper application start", async ({ page }) => {
      await page.goto(`${PORTAL_BASE_URL}/apply`);
      await expect(page).toHaveURL(/\/apply/);
      await expect(page.getByRole("heading", { name: /apply to join/i })).toBeVisible();
      const start = page
        .getByRole("heading", { name: /before you apply/i })
        .or(page.getByRole("button", { name: /^next$/i }))
        .or(page.getByRole("button", { name: /continue with email/i }))
        .or(page.getByRole("alert").filter({ hasText: /temporarily unavailable/i }));
      await expect(start.first()).toBeVisible();
    });
  });

  test.describe("Protected routes bounce signed-out users", () => {
    const expectsAuthRedirect = async (page: Page, url: string) => {
      await page.goto(url);
      await page.waitForURL(/\/(login|sign-in)(\/|\?|$)/, { timeout: 15_000 });
      expect(page.url()).toMatch(/\/(login|sign-in)/);
    };

    test("platform /orgs requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, `${PLATFORM_BASE_URL}/orgs`);
    });

    test("portal /admin/dashboard requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, `${PORTAL_BASE_URL}/admin/dashboard`);
    });

    test("portal /member/dashboard requires auth", async ({ page }) => {
      await expectsAuthRedirect(page, `${PORTAL_BASE_URL}/member/dashboard`);
    });
  });
});
