import { expect, type Page } from "@playwright/test";

import { AUTH_BASE_URL } from "../config";

/**
 * Visiting /login on portal/platform while signed in must bounce to the auth
 * app (canonical login surface). Auth may still render `/login` even with a
 * session — the contract is the cross-app redirect, not "leave every /login URL".
 */
export async function expectSignedInRedirectsAwayFromLogin(page: Page): Promise<void> {
  const response = await page.goto("/login");
  await page.waitForLoadState("domcontentloaded");
  expect(response?.status()).toBeLessThan(500);
  const authOrigin = new URL(AUTH_BASE_URL).origin;
  expect(page.url().startsWith(authOrigin)).toBe(true);
  expect(page.url()).toMatch(/\/login(\/|$|\?)/);
}

/**
 * Asserts that the page does NOT show any of the access-denied UI variants
 * (NotAMember, forbidden, access denied). Use after a role-aware navigation
 * to confirm the user actually has access to the page they landed on.
 */
export async function expectNoAccessDeniedUI(page: Page): Promise<void> {
  await expect(page.getByText(/not a member|forbidden|access denied/i)).toHaveCount(0);
}
