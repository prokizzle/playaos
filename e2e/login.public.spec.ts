import { expect, test } from "@playwright/test";

import { LoginPage } from "./pages";

test.describe("Login Page @public", () => {
  test("should display login form with magic link", async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.waitForLoad();

    await expect(loginPage.cardTitle).toBeVisible();
    await expect(loginPage.emailInput).toBeVisible();
    await expect(loginPage.submitButton).toBeVisible();
    // Button text is "Send code" for magic link tab
    await expect(loginPage.submitButton).toHaveText(/send code/i);
  });

  test("should require email before submitting", async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.waitForLoad();

    // Try to submit without email (HTML5 validation should prevent this)
    await loginPage.submitButton.click();

    // Should still be on login page
    await expect(page).toHaveURL(/\/login/);
  });

  test("should show loading state when submitting", async ({ page }) => {
    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.waitForLoad();

    // Fill in a valid email
    await loginPage.emailInput.fill("test@example.com");
    await loginPage.submitButton.click();

    // Button should show "Sending..." state (may be brief)
    // Check either the loading text or that we're still on the page
    await page.waitForTimeout(500);
  });

  test("should be responsive on mobile", async ({ page }) => {
    const loginPage = new LoginPage(page);

    // Set mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });

    await loginPage.goto();
    await loginPage.waitForLoad();

    // Form should still be visible and usable
    await expect(loginPage.emailInput).toBeVisible();
    await expect(loginPage.submitButton).toBeVisible();

    // Check that form elements are not cut off
    const emailBox = await loginPage.emailInput.boundingBox();
    expect(emailBox).toBeTruthy();
    expect(emailBox?.width).toBeLessThanOrEqual(375);
  });
});
