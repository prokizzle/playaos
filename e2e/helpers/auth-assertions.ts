import { expect, type Page } from "@playwright/test";

/**
 * Visiting /login while signed in must server-side redirect away from the
 * form. Checks final URL is not /login and that the response wasn't a 5xx.
 */
export async function expectSignedInRedirectsAwayFromLogin(page: Page): Promise<void> {
  const response = await page.goto("/login");
  await page.waitForLoadState("domcontentloaded");
  expect(page.url()).not.toMatch(/\/login(\/|$|\?)/);
  expect(response?.status()).toBeLessThan(500);
}

/**
 * Asserts that the page does NOT show any of the access-denied UI variants
 * (NotAMember, forbidden, access denied). Use after a role-aware navigation
 * to confirm the user actually has access to the page they landed on.
 */
export async function expectNoAccessDeniedUI(page: Page): Promise<void> {
  await expect(page.getByText(/not a member|forbidden|access denied/i)).toHaveCount(0);
}
