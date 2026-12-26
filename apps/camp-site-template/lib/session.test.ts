import { describe, expect, it } from "vitest";

import {
  clearSessionWrites,
  readSession,
  readTransaction,
  SESSION_COOKIE,
  sealTransaction,
  sessionWrites,
  TRANSACTION_MAX_AGE,
} from "./session";

const SECRET = "a-test-secret-that-is-long-enough-123";
const TOKENS = { accessToken: "at", refreshToken: "rt", expiresAt: "2031-08-01T00:00:00.000Z" };

describe("session cookie", () => {
  it("round-trips a sealed token set", async () => {
    const writes = await sessionWrites(SECRET, TOKENS, []);
    expect(writes).toHaveLength(1);
    expect(writes[0]?.name).toBe(SESSION_COOKIE);
    expect(writes[0]?.value).not.toContain("at");
    expect(await readSession(SECRET, writes)).toEqual(TOKENS);
  });

  it("does not open with another secret or a tampered value", async () => {
    const [write] = await sessionWrites(SECRET, TOKENS, []);
    if (!write) throw new Error("expected a cookie");
    expect(await readSession("another-secret-that-is-long-enough-456", [write])).toBeNull();
    expect(await readSession(SECRET, [{ ...write, value: `${write.value}x` }])).toBeNull();
  });

  it("splits a long session into chunks and reassembles it", async () => {
    const long = { ...TOKENS, accessToken: "x".repeat(6000) };
    const writes = await sessionWrites(SECRET, long, [{ name: SESSION_COOKIE, value: "old" }]);
    const names = writes.filter((w) => w.maxAge > 0).map((w) => w.name);
    expect(names).toEqual([`${SESSION_COOKIE}.0`, `${SESSION_COOKIE}.1`, `${SESSION_COOKIE}.2`]);
    // The unchunked cookie left from before is cleared.
    expect(writes).toContainEqual({ name: SESSION_COOKIE, value: "", maxAge: 0 });
    expect(
      await readSession(
        SECRET,
        writes.filter((w) => w.maxAge > 0),
      ),
    ).toEqual(long);
  });

  it("clears only session cookies", () => {
    expect(
      clearSessionWrites([
        { name: SESSION_COOKIE, value: "a" },
        { name: `${SESSION_COOKIE}.0`, value: "b" },
        { name: "theme", value: "dark" },
      ]).map((w) => w.name),
    ).toEqual([SESSION_COOKIE, `${SESSION_COOKIE}.0`]);
  });
});

describe("OAuth transaction cookie", () => {
  const transaction = { state: "st", codeVerifier: "cv", returnTo: "/member", createdAt: 1_000_000 };

  it("round-trips within its lifetime", async () => {
    const sealed = await sealTransaction(SECRET, transaction);
    expect(await readTransaction(SECRET, sealed, transaction.createdAt + 1000)).toEqual(transaction);
  });

  it("expires after its lifetime and is never read from the future", async () => {
    const sealed = await sealTransaction(SECRET, transaction);
    expect(await readTransaction(SECRET, sealed, transaction.createdAt + TRANSACTION_MAX_AGE * 1000 + 1)).toBeNull();
    expect(await readTransaction(SECRET, sealed, transaction.createdAt - 1)).toBeNull();
    expect(await readTransaction(SECRET, undefined)).toBeNull();
  });
});
