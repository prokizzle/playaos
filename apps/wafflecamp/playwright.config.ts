import { defineConfig, devices } from "@playwright/test";
import * as dotenv from "dotenv";

// Load environment variables from .env.local for E2E tests
dotenv.config({ path: ".env.local" });

// For local E2E testing: override with local Supabase defaults (standard supabase-demo keys).
// These are the well-known demo JWTs that ship with every `supabase init` — not secrets.
// To test against a remote Supabase, set PLAYWRIGHT_SUPABASE_REMOTE=1.
if (!process.env.PLAYWRIGHT_SUPABASE_REMOTE) {
  process.env.SUPABASE_URL ??= "http://127.0.0.1:54321";
  // NEXT_PUBLIC_SUPABASE_URL determines the Supabase SSR cookie name prefix.
  // Use ??= so we don't override a value already loaded from .env.local —
  // when `reuseExistingServer` is true the dev server uses its own .env.local,
  // and the cookie name must match whatever URL the running server was started with.
  process.env.NEXT_PUBLIC_SUPABASE_URL ??= process.env.SUPABASE_URL;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??=
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0";
  process.env.SUPABASE_SECRET_KEY ??=
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU";
  process.env.SUPABASE_SERVICE_ROLE_KEY ??= process.env.SUPABASE_SECRET_KEY;
  process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000";

  // Webhook secrets for integration tests (only used locally)
  process.env.GIVEBUTTER_WEBHOOK_SECRET ??= "e2e-givebutter-test-secret";
  process.env.DOCUMENSO_WEBHOOK_SECRET ??= "e2e-documenso-test-secret";
  process.env.RESEND_WEBHOOK_SECRET ??= "e2e-resend-test-secret";
}

/**
 * Playwright E2E Test Configuration
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  // Test directory
  testDir: "./e2e",

  // Setup projects run before their dependent test projects. Authenticated
  // tests use saved storageState — safe to parallelize across files.
  fullyParallel: false,

  // Fail the build on CI if you accidentally left test.only in the source code
  forbidOnly: !!process.env.CI,

  // Retry failed tests (more retries in CI for flaky tests)
  retries: process.env.CI ? 2 : 0,

  // Test projects reuse stored auth state. Public routes are warmed once before
  // public smoke tests to avoid cold-route compilation races under worker load.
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
    // Base URL for navigation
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
  },

  // Configure projects for major browsers
  projects: [
    // Authentication setup - runs before tests that need auth
    {
      name: "setup",
      testMatch: /auth\.setup\.ts/,
    },

    // Public route warm-up - compiles cold public pages before parallel smoke tests.
    {
      name: "public-setup",
      testMatch: /public\.setup\.ts/,
    },

    // Desktop browsers (authenticated tests only)
    {
      name: "chromium",
      testIgnore: [/.*\.public\.spec\.ts/, /.*\.visual\.spec\.ts/],
      use: {
        ...devices["Desktop Chrome"],
        storageState: "e2e/.auth/user.json",
      },
      dependencies: ["setup"],
    },

    // Mobile viewports (authenticated tests only)
    // CI-only by default — run locally with: npx playwright test --project=mobile-chrome
    ...(process.env.CI
      ? [
          {
            name: "mobile-chrome",
            testIgnore: [/.*\.public\.spec\.ts/, /.*\.visual\.spec\.ts/],
            use: {
              ...devices["Pixel 5"],
              storageState: "e2e/.auth/user.json",
            },
            dependencies: ["setup"],
          },
        ]
      : []),

    // Tests that don't require authentication
    {
      name: "public",
      testMatch: /.*\.public\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["public-setup"],
    },

    // Visual regression snapshots (PLA-1191 step 4). Opt-in so normal runs/CI
    // never fail on a missing baseline. Generate/refresh baselines in an
    // environment with a seeded local waffles Supabase:
    //   VISUAL_TESTS=1 npx playwright test --project=visual --update-snapshots
    // Then review the images (Nick's dogfood is the look/feel contract).
    ...(process.env.VISUAL_TESTS === "1"
      ? [
          {
            name: "visual",
            testMatch: /.*\.visual\.spec\.ts/,
            use: {
              ...devices["Desktop Chrome"],
              storageState: "e2e/.auth/user.json",
              viewport: { width: 1280, height: 720 },
            },
            dependencies: ["setup"],
          },
        ]
      : []),
  ],

  // Run local dev server before starting tests
  webServer: {
    command: "pnpm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000, // 2 minutes to start
    env: Object.fromEntries(
      Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ) as Record<string, string>,
  },
});
