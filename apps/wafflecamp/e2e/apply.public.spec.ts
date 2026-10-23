import { expect, test } from "@playwright/test";

test.describe("Application Page (Unauthenticated) @public", () => {
  test("should display email entry form for unauthenticated users", async ({ page }) => {
    await page.goto("/apply");

    // Should show the email entry form - heading says "Camper Application"
    await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
    // Email input uses placeholder since fieldset-legend doesn't create proper label association
    await expect(page.getByPlaceholder(/you@example\.com|email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /continue with email/i })).toBeVisible();
  });

  test("should show disabled button until first name, last name, and email are entered", async ({ page }) => {
    await page.goto("/apply");

    const continueButton = page.getByRole("button", { name: /continue with email/i });

    // Button should be disabled initially (all fields required)
    await expect(continueButton).toBeDisabled();

    await page.getByRole("textbox", { name: /first name/i }).fill("Test");
    await expect(continueButton).toBeDisabled();

    await page.getByRole("textbox", { name: /last name/i }).fill("User");
    await expect(continueButton).toBeDisabled();

    await page.getByPlaceholder(/you@example\.com|email/i).fill("test@example.com");

    await expect(continueButton).toBeEnabled();
  });

  test("should preserve referral code in URL", async ({ page }) => {
    await page.goto("/apply?ref=abc123");

    // The ref parameter should be in the URL
    expect(page.url()).toContain("ref=abc123");

    // Page should still show the application entry
    await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
  });

  test("should be responsive on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/apply");

    // Form should be visible and properly sized
    const emailInput = page.getByPlaceholder(/you@example\.com|email/i);
    await expect(emailInput).toBeVisible();

    const inputBox = await emailInput.boundingBox();
    expect(inputBox).toBeTruthy();
    expect(inputBox?.width).toBeLessThanOrEqual(375);
  });
});
