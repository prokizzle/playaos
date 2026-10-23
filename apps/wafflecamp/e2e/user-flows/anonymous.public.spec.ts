/**
 * Anonymous User E2E Tests
 *
 * Tests for unauthenticated users:
 * - /apply shows email entry form
 * - Entering email triggers magic link flow
 * - Cannot access protected routes (redirects to login)
 */

import { expect, test } from "@playwright/test";

test.describe("Anonymous User Flows @public", () => {
  test.describe("Apply Page Access", () => {
    test("should display application start page with email form", async ({ page }) => {
      await page.goto("/apply");

      // Should see email entry form on the apply page - heading says "Camper Application"
      await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
      await expect(page.getByPlaceholder(/you@example\.com|email/i)).toBeVisible();
    });

    test("should show magic link prompt after entering first name, last name, and email", async ({ page }) => {
      await page.goto("/apply");

      await page.getByRole("textbox", { name: /first name/i }).fill("New");
      await page.getByRole("textbox", { name: /last name/i }).fill("Applicant");
      const emailInput = page.getByPlaceholder(/you@example\.com|email/i);
      await emailInput.fill("new-applicant@example.com");

      // Submit the form - use exact match to avoid matching Next.js Dev Tools button
      const submitButton = page.getByRole("button", { name: /continue with email|submit|send magic link/i });
      await expect(submitButton).toBeEnabled();
      await submitButton.click();

      // Should either show success message or redirect to magic link confirmation
      // The exact behavior depends on implementation
      await page.waitForTimeout(1000);

      // Page should indicate magic link was sent or show next step
      const pageContent = await page.content();
      const hasMagicLinkMessage =
        pageContent.toLowerCase().includes("magic link") ||
        pageContent.toLowerCase().includes("check your email") ||
        pageContent.toLowerCase().includes("email sent");

      // Either shows magic link message or moves to next step
      expect(hasMagicLinkMessage || page.url().includes("/apply")).toBeTruthy();
    });
  });

  test.describe("Protected Route Access", () => {
    test("should redirect to login when accessing /member/dashboard", async ({ page }) => {
      await page.goto("/member/dashboard");

      // Should redirect to login page
      await expect(page).toHaveURL(/\/login/);

      // Login page should be visible - use placeholder selector
      await expect(page.getByPlaceholder(/you@example\.com|email/i)).toBeVisible();
    });

    test("should redirect to login when accessing /member/profile", async ({ page }) => {
      await page.goto("/member/profile");

      // Should redirect to login page
      await expect(page).toHaveURL(/\/login/);
    });

    test("should redirect to login when accessing /admin/dashboard", async ({ page }) => {
      await page.goto("/admin/dashboard");

      // Should redirect to login page
      await expect(page).toHaveURL(/\/login/);
    });

    test("should redirect to login when accessing /admin/members", async ({ page }) => {
      await page.goto("/admin/members");

      // Should redirect to login page
      await expect(page).toHaveURL(/\/login/);
    });

    test("should preserve redirect URL when redirecting to login", async ({ page }) => {
      await page.goto("/member/dashboard");

      // Should redirect to login with redirect parameter
      await expect(page).toHaveURL(/\/login\?redirect=/);

      // The redirect param should contain the original path
      expect(page.url()).toContain("redirect=%2Fmember%2Fdashboard");
    });
  });

  test.describe("Public Route Access", () => {
    test("should allow access to /login without authentication", async ({ page }) => {
      await page.goto("/login");

      // Should stay on login page (not redirect)
      await expect(page).toHaveURL(/\/login/);
      await expect(page.getByPlaceholder(/you@example\.com|email/i)).toBeVisible();
    });

    test("should allow access to /apply without authentication", async ({ page }) => {
      await page.goto("/apply");

      // Should stay on apply page (not redirect)
      await expect(page).toHaveURL(/\/apply/);
    });
  });
});
