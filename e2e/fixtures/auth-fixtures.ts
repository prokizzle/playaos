/**
 * E2E Authentication Fixtures
 *
 * Provides reusable authentication helpers for different user types.
 * Each Playwright worker gets its own set of seed users so parallel
 * password resets / sign-ins never collide.
 *
 * UUID scheme:  e2e00000-0000-0000-{worker}-00000000000{slot}
 * Email scheme: {prefix}-w{worker}@camp.local (worker 0 has no suffix)
 */

import { type APIRequestContext, test as base, expect, type Page } from "@playwright/test";

import { PORTAL_BASE_URL } from "../config";

/**
 * Available test user types
 * These correspond to users seeded in supabase/seed.sql
 */
export type UserType =
  | "anonymous"
  | "e2e-test"
  | "applicant-fresh"
  | "applicant-draft"
  | "member-incomplete"
  | "member-complete"
  | "member-no-onboarding"
  | "admin"
  | "super-admin";

/**
 * Test user configuration
 */
interface TestUser {
  id: string;
  email: string;
  role: string;
}

/**
 * Base user definitions — slot number and email prefix per user type.
 * The actual UUID and email are computed per worker at runtime.
 */
const USER_SLOTS: Record<Exclude<UserType, "anonymous">, { slot: number; emailPrefix: string; role: string }> = {
  "e2e-test": { slot: 1, emailPrefix: "e2e-test", role: "applicant" },
  "applicant-fresh": { slot: 2, emailPrefix: "applicant-fresh", role: "applicant" },
  "applicant-draft": { slot: 3, emailPrefix: "applicant-draft", role: "applicant" },
  "member-incomplete": { slot: 4, emailPrefix: "member-incomplete", role: "member" },
  "member-complete": { slot: 5, emailPrefix: "member-complete", role: "member" },
  "member-no-onboarding": { slot: 8, emailPrefix: "member-no-onboarding", role: "member" },
  admin: { slot: 6, emailPrefix: "admin", role: "admin" },
  "super-admin": { slot: 7, emailPrefix: "super-admin", role: "super_admin" },
};

/**
 * Build worker-specific user from slot definition.
 * Worker 0 uses original emails (no suffix) for backward compatibility.
 */
export function getUserForWorker(userType: Exclude<UserType, "anonymous">, workerIndex: number): TestUser {
  const { slot, emailPrefix, role } = USER_SLOTS[userType];
  const workerHex = workerIndex.toString().padStart(4, "0");
  const id = `e2e00000-0000-0000-${workerHex}-00000000000${slot}`;
  const email = workerIndex === 0 ? `${emailPrefix}@camp.local` : `${emailPrefix}-w${workerIndex}@camp.local`;
  return { id, email, role };
}

/**
 * Backward-compatible static map (worker 0 users).
 * Kept for any code that imports TEST_USERS directly.
 */
export const TEST_USERS: Record<Exclude<UserType, "anonymous">, TestUser> = Object.fromEntries(
  Object.keys(USER_SLOTS).map((userType) => [
    userType,
    getUserForWorker(userType as Exclude<UserType, "anonymous">, 0),
  ]),
) as Record<Exclude<UserType, "anonymous">, TestUser>;

/**
 * Environment configuration
 */
const config = {
  mailpitUrl: process.env.MAILPIT_URL || "http://127.0.0.1:54324",
  supabaseUrl: process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:64321",
  serviceRoleKey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY,
};

const TEST_USER_PASSWORD = "test-password-e2e-123!";

/**
 * Authenticate a user via direct API and cookie injection
 * This is more reliable than magic link flow as it doesn't depend on email
 */
async function authenticateUser(
  page: Page,
  context: import("@playwright/test").BrowserContext,
  request: APIRequestContext,
  userId: string,
  email: string,
): Promise<boolean> {
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!config.serviceRoleKey || !supabaseAnonKey) {
    return false;
  }

  // Create or update the test user with a password (using admin API)
  // First try to update with PUT (for existing users), then fall back to POST (for new users)
  let userCreated = false;
  try {
    const updateResponse = await request.put(`${config.supabaseUrl}/auth/v1/admin/users/${userId}`, {
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
      data: {
        password: TEST_USER_PASSWORD,
        email_confirm: true,
      },
    });
    if (updateResponse.ok()) {
      userCreated = true;
    }
  } catch (_e) {
    // Update failed, try to create new user
  }

  if (!userCreated) {
    try {
      const createResponse = await request.post(`${config.supabaseUrl}/auth/v1/admin/users`, {
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: `Bearer ${config.serviceRoleKey}`,
          "Content-Type": "application/json",
        },
        data: {
          id: userId,
          email,
          password: TEST_USER_PASSWORD,
          email_confirm: true,
        },
      });
      if (createResponse.ok()) {
        userCreated = true;
      }
    } catch (_e2) {
      // Both failed, continue to sign-in attempt
    }
  }

  // Sign in using the Supabase REST API
  const signInResponse = await request.post(`${config.supabaseUrl}/auth/v1/token?grant_type=password`, {
    headers: {
      apikey: supabaseAnonKey,
      "Content-Type": "application/json",
    },
    data: {
      email,
      password: TEST_USER_PASSWORD,
    },
  });

  if (!signInResponse.ok()) {
    const _error = await signInResponse.text();
    return false;
  }

  const session = await signInResponse.json();

  // Supabase SSR stores auth in cookies with a specific pattern
  const projectRef = new URL(config.supabaseUrl).hostname.split(".")[0];
  const cookieName = `sb-${projectRef}-auth-token`;

  const sessionValue = JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + session.expires_in,
    expires_in: session.expires_in,
    token_type: session.token_type,
    user: session.user,
  });

  // Cookie domain/protocol must match the portal host. Use shared e2e/config
  // so LOCAL_APPS/CI get http://…:3001 (secure:false) instead of an https fallback.
  const portalUrl = new URL(PORTAL_BASE_URL);
  const hostname = portalUrl.hostname;
  const cookieDomain =
    hostname === "localhost" || hostname.endsWith(".localhost")
      ? hostname
      : hostname.endsWith(".playaos.local")
        ? ".playaos.local"
        : hostname.endsWith(".playaos.app")
          ? ".playaos.app"
          : hostname;

  await context.addCookies([
    {
      name: cookieName,
      value: sessionValue,
      domain: cookieDomain,
      path: "/",
      httpOnly: false,
      secure: portalUrl.protocol === "https:",
      sameSite: "Lax",
    },
  ]);

  // Navigate to verify the session works
  await page.goto("/");

  return true;
}

/**
 * Reset test data for a user (e.g., clear applications)
 */
async function resetUserData(request: APIRequestContext, userId: string): Promise<void> {
  if (!config.serviceRoleKey) {
    return;
  }

  try {
    // Delete applications for this user
    await request.delete(`${config.supabaseUrl}/rest/v1/applications?user_id=eq.${userId}`, {
      headers: {
        apikey: config.serviceRoleKey,
        Authorization: `Bearer ${config.serviceRoleKey}`,
        "Content-Type": "application/json",
      },
    });
  } catch (_e) {
    // Reset optional; ignore.
  }
}

/**
 * Extended test type with authentication fixture.
 * Uses workerIndex to pick worker-specific seed users,
 * eliminating auth race conditions in parallel execution.
 */
export const test = base.extend<{
  authenticateAs: (userType: UserType, options?: { resetData?: boolean }) => Promise<void>;
}>({
  authenticateAs: async ({ page, context, request }, use, workerInfo) => {
    const authenticate = async (userType: UserType, options: { resetData?: boolean } = {}) => {
      if (userType === "anonymous") {
        return;
      }

      const user = getUserForWorker(userType, workerInfo.workerIndex);

      // Optionally reset user data
      if (options.resetData) {
        await resetUserData(request, user.id);
      }

      // Authenticate via direct API and cookie injection
      const success = await authenticateUser(page, context, request, user.id, user.email);

      if (!success) {
        throw new Error(`Failed to authenticate as ${userType} (worker ${workerInfo.workerIndex}, ${user.email})`);
      }
    };

    await use(authenticate);
  },
});

// Re-export expect for convenience
export { expect };
