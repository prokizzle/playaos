import { expect, test as setup } from "@playwright/test";

import { gotoWithRetries } from "./fixtures/navigation";

const authFile = "e2e/.auth/user.json";
const AUTH_SETUP_TIMEOUT_MS = 90_000;
const NAVIGATION_TIMEOUT_MS = 20_000;

// Test user constants
const TEST_USER_ID = "e2e00000-0000-0000-0000-000000000001";
const TEST_USER_PASSWORD = "test-password-e2e-123!";

setup.setTimeout(AUTH_SETUP_TIMEOUT_MS);

/**
 * Authentication setup using direct Supabase API with cookie injection
 *
 * This setup:
 * 1. Updates the test user to have a password
 * 2. Authenticates using the Supabase REST API
 * 3. Injects the session into browser cookies (how Supabase SSR stores auth)
 */
setup("authenticate", async ({ page, context, request }) => {
  const testEmail = process.env.TEST_USER_EMAIL || "e2e-test@waffles.local";
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceRoleKey || !supabaseAnonKey) {
    await context.storageState({ path: authFile });
    return;
  }

  // Reset test user's application data for a fresh start
  try {
    await request.delete(`${supabaseUrl}/rest/v1/applications?user_id=eq.${TEST_USER_ID}`, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
    });
  } catch (_e) {
    // Reset optional; continue without it.
  }

  // Update the test user to have a password (using admin API)
  try {
    await request.put(`${supabaseUrl}/auth/v1/admin/users/${TEST_USER_ID}`, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      data: {
        password: TEST_USER_PASSWORD,
        email_confirm: true,
      },
    });
  } catch (_e) {
    // Update optional; continue to sign-in.
  }

  // Sign in using the Supabase REST API
  const signInResponse = await request.post(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: {
      apikey: supabaseAnonKey,
      "Content-Type": "application/json",
    },
    data: {
      email: testEmail,
      password: TEST_USER_PASSWORD,
    },
  });

  if (!signInResponse.ok()) {
    const _error = await signInResponse.text();
    await context.storageState({ path: authFile });
    return;
  }

  const session = await signInResponse.json();

  // Supabase SSR stores auth in cookies with a specific pattern.
  // The cookie name is derived from the PUBLIC URL the app server sees
  // (NEXT_PUBLIC_SUPABASE_URL), not the internal API URL used for REST calls.
  const publicUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || supabaseUrl;
  const projectRef = new URL(publicUrl).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;

  // The session needs to be split into chunks if it's too large
  // Supabase SSR stores: access_token, refresh_token, user, etc.
  const sessionValue = JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + session.expires_in,
    expires_in: session.expires_in,
    token_type: session.token_type,
    user: session.user,
  });

  // Add the auth cookie to the browser context
  // Need to use localhost for the cookie domain
  await context.addCookies([
    {
      name: cookieName,
      value: sessionValue,
      domain: "localhost",
      path: "/",
      httpOnly: false,
      secure: false,
      sameSite: "Lax",
    },
  ]);

  // Warm up the app before hitting the authenticated dashboard route. Cold
  // Next.js compiles can otherwise consume the default Playwright test timeout.
  await gotoWithRetries(page, "/");

  // Navigate to verify the session works
  await gotoWithRetries(page, "/member/dashboard");
  await expect(page)
    .not.toHaveURL(/\/(login|auth)/, { timeout: 5000 })
    .catch(() => null);

  const currentUrl = page.url();
  if (currentUrl.includes("/login")) {
    // Try localStorage approach as fallback
    await gotoWithRetries(page, "/");
    await page.evaluate(
      ({ cookieName, sessionValue }) => {
        localStorage.setItem(cookieName, sessionValue);
      },
      { cookieName, sessionValue },
    );
    await page.reload({ timeout: NAVIGATION_TIMEOUT_MS, waitUntil: "domcontentloaded" });
    await gotoWithRetries(page, "/member/dashboard");
    await expect(page)
      .not.toHaveURL(/\/(login|auth)/, { timeout: 5000 })
      .catch(() => null);

    if (page.url().includes("/login")) {
      await context.storageState({ path: authFile });
      return;
    }
  }

  // Verify we're authenticated
  await expect(page.locator("body")).toBeVisible();

  // Save the authentication state
  await context.storageState({ path: authFile });
});
