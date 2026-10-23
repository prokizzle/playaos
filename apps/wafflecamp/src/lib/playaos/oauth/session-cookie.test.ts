// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type CookieWrite,
  clearSessionCookieWrites,
  openTransaction,
  readSessionCookie,
  SESSION_COOKIE_NAME,
  sealTransaction,
  sessionCookieWrites,
} from "./session-cookie";

const SESSION = { accessToken: "access-1", refreshToken: "refresh-1", expiresAt: 1_900_000_000 };
const now = () => Math.floor(Date.now() / 1000);

function asCookies(writes: CookieWrite[]) {
  return writes.filter((write) => write.maxAge > 0).map(({ name, value }) => ({ name, value }));
}

beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "a".repeat(32));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("session cookie", () => {
  it("round-trips a session through one cookie", () => {
    const writes = sessionCookieWrites(SESSION, []);

    expect(writes).toHaveLength(1);
    expect(writes[0]?.name).toBe(SESSION_COOKIE_NAME);
    expect(writes[0]?.value).not.toContain("access-1");
    expect(readSessionCookie(asCookies(writes))).toEqual(SESSION);
  });

  it("reads a tampered cookie as absent", () => {
    const [write] = sessionCookieWrites(SESSION, []);
    const value = write?.value ?? "";
    const flipped = `${value.slice(0, 20)}${value[20] === "A" ? "B" : "A"}${value.slice(21)}`;

    expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: flipped }])).toBeNull();
    expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: "garbage" }])).toBeNull();
  });

  it("reads a cookie sealed under another key as absent", () => {
    const [write] = sessionCookieWrites(SESSION, []);
    vi.stubEnv("PLAYAOS_SESSION_SECRET", "b".repeat(32));

    expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: write?.value ?? "" }])).toBeNull();
  });

  it("does not accept a transaction cookie as a session", () => {
    const sealed = sealTransaction({ state: "s", codeVerifier: "v", next: null, createdAt: now() });

    expect(readSessionCookie([{ name: SESSION_COOKIE_NAME, value: sealed }])).toBeNull();
  });

  it("chunks an oversized session and reassembles it", () => {
    const big = { ...SESSION, accessToken: "x".repeat(6000) };
    const writes = sessionCookieWrites(big, [{ name: SESSION_COOKIE_NAME, value: "old" }]);

    expect(writes.map((write) => write.name)).toEqual([
      `${SESSION_COOKIE_NAME}.0`,
      `${SESSION_COOKIE_NAME}.1`,
      `${SESSION_COOKIE_NAME}.2`,
      SESSION_COOKIE_NAME,
    ]);
    expect(writes.at(-1)?.maxAge).toBe(0);
    expect(writes.every((write) => write.value.length <= 3800)).toBe(true);
    expect(readSessionCookie(asCookies(writes))).toEqual(big);
  });

  it("expires leftover chunks when the session fits in one cookie again", () => {
    const writes = sessionCookieWrites(SESSION, [
      { name: `${SESSION_COOKIE_NAME}.0`, value: "a" },
      { name: `${SESSION_COOKIE_NAME}.1`, value: "b" },
      { name: "unrelated", value: "c" },
    ]);

    expect(writes.map((write) => [write.name, write.maxAge > 0])).toEqual([
      [SESSION_COOKIE_NAME, true],
      [`${SESSION_COOKIE_NAME}.0`, false],
      [`${SESSION_COOKIE_NAME}.1`, false],
    ]);
  });

  it("clears every session cookie and nothing else", () => {
    const writes = clearSessionCookieWrites([
      { name: SESSION_COOKIE_NAME, value: "a" },
      { name: `${SESSION_COOKIE_NAME}.0`, value: "b" },
      { name: "auth_redirect", value: "c" },
    ]);

    expect(writes).toEqual([
      { name: SESSION_COOKIE_NAME, value: "", maxAge: 0 },
      { name: `${SESSION_COOKIE_NAME}.0`, value: "", maxAge: 0 },
    ]);
  });

  it("throws, rather than signing everyone out, when the secret is missing", () => {
    const [write] = sessionCookieWrites(SESSION, []);
    vi.stubEnv("PLAYAOS_SESSION_SECRET", "");

    expect(() => readSessionCookie([{ name: SESSION_COOKIE_NAME, value: write?.value ?? "" }])).toThrow(
      /PLAYAOS_SESSION_SECRET is not set/,
    );
  });
});

describe("transaction cookie", () => {
  it("round-trips a fresh transaction", () => {
    const tx = { state: "state-1", codeVerifier: "verifier-1", next: "/member/dashboard", createdAt: now() };

    expect(openTransaction(sealTransaction(tx))).toEqual(tx);
  });

  it("rejects a transaction older than ten minutes", () => {
    const tx = { state: "s", codeVerifier: "v", next: null, createdAt: now() - 601 };

    expect(openTransaction(sealTransaction(tx))).toBeNull();
  });

  it("reads a missing or tampered transaction as absent", () => {
    expect(openTransaction(undefined)).toBeNull();
    expect(openTransaction("not-a-cookie")).toBeNull();
  });
});
