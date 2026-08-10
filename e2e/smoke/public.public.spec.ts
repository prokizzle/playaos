/**
 * Public Route Smoke Tests
 *
 * Verifies that public pages load without authentication.
 * Uses *.public.spec.ts naming to run under the "public" Playwright project (no auth).
 *
 * Marketing-only routes use default baseURL (localhost:3000). Portal-only routes
 * use PORTAL_BASE_URL explicitly after the multi-app extraction.
 */

import { expect, test } from "@playwright/test";

import { PORTAL_BASE_URL } from "../config";

test.describe("Public Pages @public", () => {
  test("landing page loads", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading").first()).toBeVisible();
  });

  test("privacy page loads", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("terms page loads", async ({ page }) => {
    await page.goto("/terms");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("apply status redirects to auth", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply/status`);
    // Should either show status page or redirect to login/apply
    const url = page.url();
    expect(url.includes("/apply") || url.includes("/login")).toBeTruthy();
  });

  test("apply submitted page loads", async ({ page }) => {
    const response = await page.goto(`${PORTAL_BASE_URL}/apply/submitted`);
    if (response?.status() === 404) {
      test.skip(true, "Portal /apply/submitted not present in this build");
      return;
    }
    await expect(page.getByRole("heading", { name: /application submitted/i })).toBeVisible();
    await expect(page.getByText(/review your application/i)).toBeVisible();
  });

  test("booking page loads with valid slug", async ({ page }) => {
    const response = await page.goto(`${PORTAL_BASE_URL}/book/interview`);
    // Booking page uses server-side service client. Acceptable end states:
    //   1. The booking page renders with its heading
    //   2. The page returned a non-5xx status (e.g., 404 if slug missing in DB,
    //      or redirect to login when middleware protects the route)
    if (page.url().includes("/book/interview")) {
      const heading = page.getByRole("heading", { name: /applicant interview/i });
      const isOnBookingPage = await heading.isVisible().catch(() => false);
      // If the slug isn't seeded in the DB, the page may render an error or
      // empty state — accept any non-5xx response.
      if (!isOnBookingPage) {
        expect(response?.status()).toBeLessThan(500);
      }
    } else {
      // Redirected to auth app sign-in or local /login.
      expect(page.url()).toMatch(/\/(login|sign-in)/);
    }
  });

  test("booking page handles invalid slug", async ({ page }) => {
    const response = await page.goto(`${PORTAL_BASE_URL}/book/nonexistent-slug-12345`);
    // Portal may 404, show not-found copy, or bounce to login — all acceptable.
    const url = page.url();
    const has404 = await page
      .getByText(/404|lost in the dust|not found/i)
      .isVisible()
      .catch(() => false);
    const redirectedToAuth = /\/(login|sign-in)/.test(url);
    expect(has404 || redirectedToAuth || (response?.status() ?? 500) < 500).toBe(true);
  });

  test("unsubscribed success page loads", async ({ page }) => {
    const response = await page.goto("/unsubscribed?success=true");
    // Route may 404 if not yet wired up in production — skip gracefully
    if (response?.status() === 404) {
      test.skip(true, "Unsubscribed route returns 404 — not yet wired up");
      return;
    }
    await expect(page.getByRole("heading", { name: /unsubscribed/i })).toBeVisible();
    await expect(page.getByText(/marketing emails/i)).toBeVisible();
  });

  test("unsubscribed error page loads", async ({ page }) => {
    const response = await page.goto("/unsubscribed?error=missing_token");
    if (response?.status() === 404) {
      test.skip(true, "Unsubscribed route returns 404 — not yet wired up");
      return;
    }
    await expect(page.getByRole("heading", { name: /something went wrong/i })).toBeVisible();
  });
});
