/**
 * Playwright E2E — NOT a pull-request gate.
 *
 * `.github/workflows/e2e.yml` runs on a nightly `schedule` (and `workflow_dispatch`).
 * It does not run on `push` / `pull_request`. Specs here are a regression net you invoke
 * (or that fires overnight), not coverage that protects every PR. Merge gates are still
 * Lint / Type Check / Unit Tests / Build in `ci.yml`. See CLAUDE.md ("E2E") and PLA-1046.
 */
import { defineConfig, devices } from "@playwright/test";
import * as dotenv from "dotenv";

import { AUTH_BASE_URL, BASE_DOMAIN, LOCAL_APPS, PLATFORM_BASE_URL, PORTAL_BASE_URL } from "./e2e/config";

// Load environment variables from .env.local for E2E tests
dotenv.config({ path: ".env.local" });

// For local E2E testing: override with local Supabase defaults (standard supabase-demo keys).
// These are the well-known demo JWTs that ship with every `supabase init` — not secrets.
// To test against a remote Supabase, set PLAYWRIGHT_SUPABASE_REMOTE=1.
if (!process.env.PLAYWRIGHT_SUPABASE_REMOTE) {
  // Must match supabase/config.toml api.port (64321) — not the stock 54321 default.
  process.env.SUPABASE_URL ??= "http://127.0.0.1:64321";
  process.env.NEXT_PUBLIC_SUPABASE_URL = process.env.SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??=
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
  process.env.SUPABASE_SECRET_KEY ??= "sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz";
  process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SECRET_KEY;
  process.env.NEXT_PUBLIC_APP_URL ??= PLATFORM_BASE_URL;
  process.env.NEXT_PUBLIC_BASE_DOMAIN ??= BASE_DOMAIN;
  process.env.AUTH_APP_URL ??= AUTH_BASE_URL;
  process.env.NEXT_PUBLIC_API_URL ??= "http://127.0.0.1:4000";

  // Webhook secrets for integration tests (only used locally)
  process.env.GIVEBUTTER_WEBHOOK_SECRET ??= "e2e-givebutter-test-secret";
  process.env.DOCUMENSO_WEBHOOK_SECRET ??= "e2e-documenso-test-secret";
  process.env.RESEND_WEBHOOK_SECRET ??= "e2e-resend-test-secret";
}

const webServerEnv = Object.fromEntries(
  Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
) as Record<string, string>;

const chromiumHostResolverArgs = LOCAL_APPS
  ? [
      // Map *.playaos.local → loopback so portal/platform/auth hosts resolve without /etc/hosts
      // or Caddy (self-hosted CI has no setuid sudo for hosts edits).
      `--host-resolver-rules=MAP ${BASE_DOMAIN} 127.0.0.1, MAP *.${BASE_DOMAIN} 127.0.0.1`,
    ]
  : [];

/**
 * Playwright E2E Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  // Test directory
  testDir: "./e2e",

  // Auth setup runs serially, but test projects
  // use saved storageState — safe to parallelize across files.
  fullyParallel: false,

  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,

  // Retry failed tests (more retries in CI for flaky tests)
  retries: process.env.CI ? 2 : 0,

  // Test projects reuse stored auth state, so parallelism is safe.
  // The setup project signs in seeded Supabase users once per role.
  workers: process.env.CI ? 2 : 4,

  // Reporter configuration
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["html", { open: "on-failure" }]],

  // Global timeout for each test
  timeout: 30_000,

  // Expect timeout
  expect: {
    timeout: 5_000,
  },

  // Shared settings for all projects
  use: {
    // Base URL for navigation (marketing / public smoke)
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000",

    // Collect trace when retrying failed test
    trace: "on-first-retry",

    // Capture screenshot on failure
    screenshot: "only-on-failure",

    // Record video on failure
    video: "on-first-retry",

    // Browser context options
    viewport: { width: 1280, height: 720 },

    // Ignore HTTPS errors (useful for local dev with self-signed certs)
    ignoreHTTPSErrors: true,

    launchOptions: {
      args: chromiumHostResolverArgs,
    },
  },

  // Configure projects for major browsers
  projects: [
    // Supabase auth setup — runs once, signs in each test user, saves per-role state
    {
      name: "supabase-setup",
      testMatch: /supabase-auth\.setup\.ts/,
    },

    // Public tests — no auth, exercises login form UI and host-based redirects
    {
      name: "public",
      testMatch: /.*\.public\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },

    // Owner tests — platform side, signed in as super_admin
    {
      name: "owner",
      testMatch: /.*\.owner\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.supabase/owner.json",
        baseURL: PLATFORM_BASE_URL,
      },
      dependencies: ["supabase-setup"],
    },

    // Admin tests — portal subdomain, admin role
    {
      name: "admin",
      testMatch: /.*\.admin\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.supabase/admin.json",
        baseURL: PORTAL_BASE_URL,
      },
      dependencies: ["supabase-setup"],
    },

    // Member tests — portal subdomain, member role
    {
      name: "member",
      testMatch: /.*\.member\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.supabase/member.json",
        baseURL: PORTAL_BASE_URL,
      },
      dependencies: ["supabase-setup"],
    },
  ],

  // Extracted apps each own a port. In CI the workflow starts production
  // `next start` processes first (PLAYWRIGHT_REUSE_SERVERS=1) — spinning five
  // `next dev` servers via webServer timed out at 180s on the self-hosted fleet.
  webServer:
    process.env.PLAYWRIGHT_REUSE_SERVERS === "1"
      ? undefined
      : [
          {
            command: "pnpm run dev",
            url: "http://localhost:3000",
            reuseExistingServer: true,
            timeout: 300_000,
            env: webServerEnv,
          },
          {
            command: "pnpm --filter @playa-os/portal dev",
            url: "http://127.0.0.1:3001",
            reuseExistingServer: true,
            timeout: 300_000,
            env: webServerEnv,
          },
          {
            command: "pnpm --filter @playa-os/platform dev",
            url: "http://127.0.0.1:3100",
            reuseExistingServer: true,
            timeout: 300_000,
            env: webServerEnv,
          },
          {
            command: "pnpm --filter @playa-os/auth-app dev",
            url: "http://127.0.0.1:3002",
            reuseExistingServer: true,
            timeout: 300_000,
            env: webServerEnv,
          },
          {
            command: "pnpm --filter @playa-os/api dev",
            url: "http://127.0.0.1:4000/health",
            reuseExistingServer: true,
            timeout: 300_000,
            env: webServerEnv,
          },
        ],
});
