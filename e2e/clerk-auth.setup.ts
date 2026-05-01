/**
 * Clerk authentication setup for Playwright E2E tests.
 *
 * Runs once per role at the start of each test session — signs in each
 * test user via Clerk's Backend API token (server-side token bypass) and
 * persists the browser session to a per-role storage state file.
 *
 * Required env (loaded from .env.local in playwright.config.ts):
 *   CLERK_SECRET_KEY
 *   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
 *   E2E_CLERK_OWNER_EMAIL  e.g. e2e-owner+clerk_test@example.com
 *   E2E_CLERK_ADMIN_EMAIL  e.g. e2e-admin+clerk_test@example.com
 *   E2E_CLERK_MEMBER_EMAIL e.g. e2e-member+clerk_test@example.com
 *   E2E_ORG_SLUG           e.g. e2e-test-camp
 */

import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { type Page, test as setup } from "@playwright/test";

import { PLATFORM_BASE_URL, PORTAL_BASE_URL } from "./config";
import path from "node:path";

setup.describe.configure({ mode: "serial" });

const STORAGE_DIR = path.join(__dirname, ".clerk");

setup("global Clerk testing token", async () => {
  await clerkSetup();
});

interface RoleSetup {
  role: "owner" | "admin" | "member";
  envVar: "E2E_CLERK_OWNER_EMAIL" | "E2E_CLERK_ADMIN_EMAIL" | "E2E_CLERK_MEMBER_EMAIL";
  baseUrl: string;
  /** Path that requires this role's session cookie to confirm sign-in worked. */
  verifyPath: string;
  /** Regex the URL must match after navigating to verifyPath. */
  verifyUrlPattern: RegExp;
}

const ROLE_SETUPS: ReadonlyArray<RoleSetup> = [
  {
    role: "owner",
    envVar: "E2E_CLERK_OWNER_EMAIL",
    baseUrl: PLATFORM_BASE_URL,
    verifyPath: "/dashboard",
    verifyUrlPattern: /\/dashboard/,
  },
  {
    role: "admin",
    envVar: "E2E_CLERK_ADMIN_EMAIL",
    baseUrl: PORTAL_BASE_URL,
    verifyPath: "/admin/dashboard",
    verifyUrlPattern: /\/admin/,
  },
  {
    role: "member",
    envVar: "E2E_CLERK_MEMBER_EMAIL",
    baseUrl: PORTAL_BASE_URL,
    verifyPath: "/member/dashboard",
    verifyUrlPattern: /\/member/,
  },
];

// /login is public and loads Clerk, so clerk.signIn() can attach a session
// to cookies scoped to the right host (vs. /, which redirects to /dashboard
// → Clerk hosted UI on the wrong domain).
async function authenticateRole(page: Page, cfg: RoleSetup) {
  const email = process.env[cfg.envVar];
  if (!email) throw new Error(`${cfg.envVar} missing — run pnpm test:e2e:seed`);

  await page.goto(`${cfg.baseUrl}/login`);
  await clerk.signIn({ page, emailAddress: email });
  // Verify session is hot before saving — protected nav must succeed
  await page.goto(`${cfg.baseUrl}${cfg.verifyPath}`);
  await page.waitForURL(cfg.verifyUrlPattern, { timeout: 10_000 });
  await page.context().storageState({ path: path.join(STORAGE_DIR, `${cfg.role}.json`) });
}

for (const cfg of ROLE_SETUPS) {
  setup(`authenticate ${cfg.role}`, async ({ page }) => {
    await authenticateRole(page, cfg);
  });
}
