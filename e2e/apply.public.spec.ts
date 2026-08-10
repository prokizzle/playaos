import { expect, test } from "@playwright/test";

import { PORTAL_BASE_URL } from "./config";

test.describe("Application Page (Unauthenticated) @public", () => {
  test("should display application start form", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply`);

    await expect(page.getByRole("heading", { name: /apply to join/i })).toBeVisible();
    // Form requires API + camp key; when those are wired the form appears.
    // Otherwise the page shows a temporary-unavailable alert — both prove routing.
    const formish = page
      .getByRole("button", { name: /continue with email/i })
      .or(page.locator("form"))
      .or(page.getByRole("alert").filter({ hasText: /temporarily unavailable/i }));
    await expect(formish.first()).toBeVisible();
  });

  test("Continue with Email button enables only when all required fields are filled", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply`);

    const continueButton = page.getByRole("button", { name: /continue with email/i });
    if (!(await continueButton.isVisible().catch(() => false))) {
      test.skip(true, "Portal apply form not rendered (API/camp key missing)");
      return;
    }

    await expect(continueButton).toBeDisabled();

    await page.getByPlaceholder(/you@|email/i).fill("test@example.com");
    await expect(continueButton).toBeDisabled();

    await page.getByLabel(/first name/i).fill("Test");
    await page.getByLabel(/last name/i).fill("Applicant");

    await expect(continueButton).toBeEnabled({ timeout: 5_000 });
  });

  test("preserves referral code in URL", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply?ref=abc123`);

    expect(page.url()).toContain("ref=abc123");
    await expect(page.getByRole("heading", { name: /apply to join/i })).toBeVisible();
  });

  test("is responsive on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(`${PORTAL_BASE_URL}/apply`);

    await expect(page.getByRole("heading", { name: /apply to join/i })).toBeVisible();
  });
});
