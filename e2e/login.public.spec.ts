import { expect, test } from "@playwright/test";

import { BASE_DOMAIN, BASE_DOMAIN_REGEX, MARKETING_BASE_URL } from "./config";
import { LoginPage } from "./pages";

const PLATFORM_LOGIN_URL_RE = new RegExp(`^https://app\\.${BASE_DOMAIN_REGEX}/login`);
const PLATFORM_SIGNUP_URL_RE = new RegExp(`^https://app\\.${BASE_DOMAIN_REGEX}/sign-up`);

test.describe("Login form (public, platform host) @public", () => {
  test("renders email + password form with forgot password CTA", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await expect(login.emailInput).toBeVisible();
    await expect(login.passwordInput).toBeVisible();
    await expect(login.submitButton).toBeVisible();
    await expect(login.submitButton).toHaveText(/sign in/i);
    await expect(login.forgotPasswordButton).toBeVisible();
  });

  test("shows inline password field error on wrong credentials", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.signIn("not-a-real-user@example.com", "definitely-wrong");

    // Either field-level error or a global alert is acceptable — silent
    // failure is the bug we're guarding against.
    const anyError = login.emailFieldError.or(login.passwordFieldError).or(login.globalErrorAlert);
    await expect(anyError.first()).toBeVisible({ timeout: 8_000 });
  });

  test("forgot password button switches to reset email step", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.clickForgotPassword();

    await expect(page.getByRole("heading", { name: /reset your password/i })).toBeVisible();
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /send reset code/i })).toBeVisible();
  });

  test("HTML5 required attribute prevents empty submission", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.submitButton.click();
    // Browser blocks submission, URL stays on /login
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("Marketing host redirects auth routes to platform @public", () => {
  // Skip if Caddy + dnsmasq aren't set up — these tests need real subdomain routing.
  test.beforeEach(async () => {
    if (process.env.PLAYWRIGHT_RUN_HOST_TESTS) return;
    if (BASE_DOMAIN !== "playaos.local") return;
    try {
      // @ts-expect-error rejectUnauthorized is a Node-only fetch option
      await fetch(`${MARKETING_BASE_URL}/`, { method: "HEAD", rejectUnauthorized: false });
    } catch (err) {
      test.skip(
        true,
        `Skipping host-redirect tests — ${MARKETING_BASE_URL} unreachable (${(err as Error).message}). Set PLAYWRIGHT_RUN_HOST_TESTS=1 to force.`,
      );
    }
  });

  test("playaos.local/login redirects to app.playaos.local/login", async ({ page }) => {
    const response = await page.goto(`${MARKETING_BASE_URL}/login`, { waitUntil: "commit" });
    await page.waitForURL(PLATFORM_LOGIN_URL_RE);
    expect(page.url()).toMatch(PLATFORM_LOGIN_URL_RE);
    expect(response?.status()).toBeLessThan(500);
  });

  test("playaos.local/sign-up redirects to app.playaos.local/sign-up", async ({ page }) => {
    await page.goto(`${MARKETING_BASE_URL}/sign-up`, { waitUntil: "commit" });
    await page.waitForURL(PLATFORM_SIGNUP_URL_RE);
    expect(page.url()).toMatch(PLATFORM_SIGNUP_URL_RE);
  });
});
