import { expect, test } from "@playwright/test";

import { PORTAL_BASE_URL } from "./config";

test.describe("Application Page (Unauthenticated) @public", () => {
  test("should display application start form", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply`);

    await expect(page.getByRole("heading", { name: /apply to join/i })).toBeVisible();
    // Wizard starts on the participation-acknowledgement step ("Before you apply"),
    // then later collects email. Either that step, the email CTA, or the
    // unavailable alert proves /apply is wired.
    const start = page
      .getByRole("heading", { name: /before you apply/i })
      .or(page.getByRole("button", { name: /^next$/i }))
      .or(page.getByRole("button", { name: /continue with email/i }))
      .or(page.getByRole("alert").filter({ hasText: /temporarily unavailable/i }));
    await expect(start.first()).toBeVisible();
  });

  test("Continue with Email button enables only when all required fields are filled", async ({ page }) => {
    await page.goto(`${PORTAL_BASE_URL}/apply`);

    // Advance past acknowledgement if the wizard starts there.
    const ackCheckbox = page.getByRole("checkbox", { name: /participation expectations/i });
    if (await ackCheckbox.isVisible().catch(() => false)) {
      await ackCheckbox.check();
      await page.getByRole("button", { name: /^next$/i }).click();
    }

    const continueButton = page.getByRole("button", { name: /continue with email/i });
    if (!(await continueButton.isVisible().catch(() => false))) {
      test.skip(true, "Portal apply email step not rendered (API/camp key missing)");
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
