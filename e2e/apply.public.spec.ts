import { expect, test } from "@playwright/test";

test.describe("Application Page (Unauthenticated) @public", () => {
  test("should display application start form", async ({ page }) => {
    await page.goto("/apply");

    await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
    await expect(page.getByPlaceholder(/you@example\.com|email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /continue with email/i })).toBeVisible();
  });

  test("Continue with Email button enables only when all required fields are filled", async ({ page }) => {
    await page.goto("/apply");

    const continueButton = page.getByRole("button", { name: /continue with email/i });

    // Initially disabled while auth state loads and fields are empty.
    await expect(continueButton).toBeDisabled();

    // Fill email only — should still be disabled (firstName + lastName required)
    await page.getByPlaceholder(/you@example\.com|email/i).fill("test@example.com");
    await expect(continueButton).toBeDisabled();

    // Fill first + last name — button should become enabled once auth state loads.
    await page.getByLabel(/first name/i).fill("Test");
    await page.getByLabel(/last name/i).fill("Applicant");

    // Wait up to 5s for the auth client to be ready.
    await expect(continueButton).toBeEnabled({ timeout: 5_000 });
  });

  test("preserves referral code in URL", async ({ page }) => {
    await page.goto("/apply?ref=abc123");

    expect(page.url()).toContain("ref=abc123");
    await expect(page.getByRole("heading", { name: /camper application/i })).toBeVisible();
  });

  test("is responsive on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/apply");

    const emailInput = page.getByPlaceholder(/you@example\.com|email/i);
    await expect(emailInput).toBeVisible();

    const inputBox = await emailInput.boundingBox();
    expect(inputBox).toBeTruthy();
    expect(inputBox?.width).toBeLessThanOrEqual(375);
  });
});
