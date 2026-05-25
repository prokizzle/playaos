/**
 * Supabase authentication setup for Playwright E2E tests.
 *
 * Runs once per role at the start of each test session, signs in seeded
 * Supabase Auth users through GoTrue, and persists per-role storage state.
 */

import { type APIRequestContext, type Page, test as setup } from "@playwright/test";

import { PLATFORM_BASE_URL, PORTAL_BASE_URL } from "./config";
import path from "node:path";

setup.describe.configure({ mode: "serial" });

const STORAGE_DIR = path.join(__dirname, ".supabase");
const TEST_USER_PASSWORD = process.env.E2E_SUPABASE_PASSWORD ?? "Test-Pwd-E2E-2026!";

const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_PUBLISHABLE_KEY;

interface RoleSetup {
  role: "owner" | "admin" | "member";
  email: string;
  baseUrl: string;
  verifyPath: string;
  verifyUrlPattern: RegExp;
}

const ROLE_SETUPS: ReadonlyArray<RoleSetup> = [
  {
    role: "owner",
    email: process.env.E2E_OWNER_EMAIL ?? "e2e-owner@playaos.test",
    baseUrl: PLATFORM_BASE_URL,
    verifyPath: "/dashboard",
    verifyUrlPattern: /\/(dashboard|orgs)(\/|$|\?)/,
  },
  {
    role: "admin",
    email: process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@playaos.test",
    baseUrl: PORTAL_BASE_URL,
    verifyPath: "/admin/dashboard",
    verifyUrlPattern: /\/admin/,
  },
  {
    role: "member",
    email: process.env.E2E_MEMBER_EMAIL ?? "e2e-member@playaos.test",
    baseUrl: PORTAL_BASE_URL,
    verifyPath: "/member/dashboard",
    verifyUrlPattern: /\/member/,
  },
];

function getSupabaseCookieName() {
  const host = new URL(SUPABASE_URL).hostname;
  const projectRef = host.split(".")[0];
  return `sb-${projectRef}-auth-token`;
}

function getCookieDomain(baseUrl: string) {
  const hostname = new URL(baseUrl).hostname;
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return hostname;
  if (hostname.endsWith(".playaos.local")) return ".playaos.local";
  if (hostname.endsWith(".playaos.app")) return ".playaos.app";
  return hostname;
}

async function signInWithSupabase(request: APIRequestContext, email: string) {
  if (!SUPABASE_PUBLISHABLE_KEY) {
    throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or SUPABASE_PUBLISHABLE_KEY missing");
  }

  const response = await request.post(`${SUPABASE_URL.replace(/\/$/, "")}/auth/v1/token?grant_type=password`, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      "Content-Type": "application/json",
    },
    data: {
      email,
      password: TEST_USER_PASSWORD,
    },
  });

  if (!response.ok()) {
    throw new Error(`Failed to sign in ${email}: ${response.status()} ${await response.text()}`);
  }

  return response.json();
}

async function authenticateRole(page: Page, request: APIRequestContext, cfg: RoleSetup) {
  const session = await signInWithSupabase(request, cfg.email);
  const baseUrl = new URL(cfg.baseUrl);
  const expiresAt = Math.floor(Date.now() / 1000) + session.expires_in;
  const sessionValue = JSON.stringify({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: expiresAt,
    expires_in: session.expires_in,
    token_type: session.token_type,
    user: session.user,
  });

  await page.context().addCookies([
    {
      name: getSupabaseCookieName(),
      value: sessionValue,
      domain: getCookieDomain(cfg.baseUrl),
      path: "/",
      httpOnly: false,
      secure: baseUrl.protocol === "https:",
      sameSite: "Lax",
      expires: expiresAt,
    },
  ]);

  await page.goto(`${cfg.baseUrl}${cfg.verifyPath}`);
  await page.waitForURL(cfg.verifyUrlPattern, { timeout: 10_000 });
  await page.context().storageState({ path: path.join(STORAGE_DIR, `${cfg.role}.json`) });
}

for (const cfg of ROLE_SETUPS) {
  setup(`authenticate ${cfg.role}`, async ({ page, request }) => {
    await authenticateRole(page, request, cfg);
  });
}
