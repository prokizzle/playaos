import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { GET } from "./route";
import { readTransaction, TRANSACTION_COOKIE } from "@/lib/playaos/session-codec";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_AUTH_BASE_URL", "https://auth.example.test");
  vi.stubEnv("PLAYAOS_OAUTH_REDIRECT_URI", "https://brc.example.test/auth/callback");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID", "client");
  vi.stubEnv("PLAYAOS_CONFIDENTIAL_CLIENT_SECRET", "secret");
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "brc-encryption-key-for-test-over-32-characters");
});
afterEach(() => vi.unstubAllEnvs());
it("binds a fresh state and S256 challenge to a server-held verifier", async () => {
  const response = await GET(new NextRequest("https://brc.example.test/auth/start?return_to=/member/profile"));
  const destination = new URL(response.headers.get("location") ?? "");
  const cookie = response.cookies.get(TRANSACTION_COOKIE);
  const tx = await readTransaction(cookie?.value);
  expect(tx?.next).toBe("/member/profile");
  expect(tx?.codeVerifier.length).toBeGreaterThanOrEqual(43);
  expect(destination.origin + destination.pathname).toBe("https://auth.example.test/oauth/authorize");
  expect(destination.searchParams.get("state")).toBe(tx?.state);
  expect(destination.searchParams.get("redirect_uri")).toBe("https://brc.example.test/auth/callback");
  expect(destination.searchParams.get("code_challenge_method")).toBe("S256");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(tx?.codeVerifier));
  expect(destination.searchParams.get("code_challenge")).toBe(Buffer.from(digest).toString("base64url"));
  expect(destination.searchParams.has("client_secret")).toBe(false);
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/auth", maxAge: 600 });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});
it("never stores an external return target", async () => {
  const response = await GET(new NextRequest("https://brc.example.test/auth/start?return_to=https://evil.example"));
  expect((await readTransaction(response.cookies.get(TRANSACTION_COOKIE)?.value))?.next).toBe("/admin");
});
it("rejects preview hosts without an explicitly registered callback", async () => {
  const response = await GET(new NextRequest("https://unknown.vercel.app/auth/start"));
  expect(new URL(response.headers.get("location") ?? "").pathname).toBe("/sign-in");
  expect(response.cookies.get(TRANSACTION_COOKIE)).toBeUndefined();
});
