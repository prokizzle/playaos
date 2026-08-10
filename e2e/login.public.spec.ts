import { expect, test } from "@playwright/test";

import { AUTH_BASE_URL, BASE_DOMAIN, BASE_DOMAIN_REGEX, LOCAL_APPS, MARKETING_BASE_URL } from "./config";
import { LoginPage } from "./pages";

const PLATFORM_LOGIN_URL_RE = new RegExp(`^https://app\\.${BASE_DOMAIN_REGEX}/login`);
const PLATFORM_SIGNUP_URL_RE = new RegExp(`^https://app\\.${BASE_DOMAIN_REGEX}/sign-up`);

test.describe("Login form (public, auth app) @public", () => {
  test("renders email + password form with passcode CTA", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await expect(login.emailInput).toBeVisible();
    await expect(login.passwordInput).toBeVisible();
    await expect(login.submitButton).toBeVisible();
    await expect(login.submitButton).toHaveText(/sign in/i);
    await expect(login.passcodeToggleButton).toBeVisible();
  });

  test("shows error alert on wrong credentials", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.signIn("not-a-real-user@example.com", "definitely-wrong");

    // Auth app surfaces failures as a global alert (or inline field error).
    const anyError = login.emailFieldError.or(login.passwordFieldError).or(login.globalErrorAlert);
    await expect(anyError.first()).toBeVisible({ timeout: 8_000 });
  });

  test("passcode toggle switches to email-code step", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.clickPasscodeToggle();

    await expect(page.getByRole("button", { name: /email me a code/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in with a password instead/i })).toBeVisible();
  });

  test("HTML5 required attribute prevents empty submission", async ({ page }) => {
    const login = new LoginPage(page);
    await login.goto();
    await login.waitForLoad();

    await login.submitButton.click();
    await expect(page).toHaveURL(new RegExp(`${AUTH_BASE_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/login`));
  });
});

test.describe("Marketing host redirects auth routes to platform @public", () => {
  // Needs Caddy HTTPS subdomain routing — skip in LOCAL_APPS / CI HTTP port mode.
  test.beforeEach(async () => {
    if (process.env.PLAYWRIGHT_RUN_HOST_TESTS) return;
    if (LOCAL_APPS) {
      test.skip(true, "Caddy HTTPS host redirects are not exercised in LOCAL_APPS mode");
      return;
    }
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
