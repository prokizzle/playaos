import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  readSessionCookie,
  sessionCookieWrites,
  sealTransaction,
  readTransaction,
  clearSessionCookieWrites,
} from "./session-codec";

beforeEach(() => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "test-key-material-for-brc-at-least-32-characters");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
const session = { accessToken: "access-token", refreshToken: "refresh-token", expiresAt: "2026-12-01T00:00:00.000Z" };
it("encrypts session tokens and round-trips realistic oversized cookies", async () => {
  const large = { ...session, accessToken: "a".repeat(5000), refreshToken: "r".repeat(1000) };
  const writes = await sessionCookieWrites(large, []);
  expect(writes.length).toBeGreaterThan(1);
  expect(writes.every((c) => c.value.length <= 3500)).toBe(true);
  expect(JSON.stringify(writes)).not.toContain(large.refreshToken);
  expect(await readSessionCookie(writes)).toEqual(large);
});
it("rejects forged, legacy JSON and truncated cookies", async () => {
  const writes = await sessionCookieWrites(session, []);
  expect(
    await readSessionCookie([
      { name: "playaos_session", value: JSON.stringify({ idToken: "old", expiresAt: session.expiresAt }) },
    ]),
  ).toBeNull();
  expect(await readSessionCookie([{ ...writes[0], value: writes[0].value.slice(0, -10) + "tampered" }])).toBeNull();
  const large = await sessionCookieWrites({ ...session, accessToken: "x".repeat(5000) }, []);
  expect(await readSessionCookie(large.slice(1))).toBeNull();
});
it("cannot replay an OAuth transaction as a session", async () => {
  const tx = await sealTransaction({
    state: "state",
    codeVerifier: "verifier",
    next: "/member",
    createdAt: Date.now(),
  });
  expect(await readSessionCookie([{ name: "playaos_session", value: tx }])).toBeNull();
});
it("expires transactions after ten minutes and rejects future timestamps", async () => {
  vi.useFakeTimers();
  const now = Date.now();
  const tx = await sealTransaction({ state: "state", codeVerifier: "verifier", next: "/member", createdAt: now });
  expect(await readTransaction(tx)).toMatchObject({ state: "state" });
  vi.setSystemTime(now + 601000);
  expect(await readTransaction(tx)).toBeNull();
  vi.setSystemTime(now - 1000);
  expect(await readTransaction(tx)).toBeNull();
});
it("expires obsolete chunks when replacing a session and clears only session cookies", async () => {
  const old = [
    { name: "playaos_session.0", value: "old" },
    { name: "playaos_session.1", value: "old" },
    { name: "unrelated", value: "keep" },
  ];
  const writes = await sessionCookieWrites(session, old);
  expect(writes.filter((c) => c.maxAge === 0).map((c) => c.name)).toEqual(["playaos_session.0", "playaos_session.1"]);
  expect(clearSessionCookieWrites(old).map((c) => c.name)).toEqual(["playaos_session.0", "playaos_session.1"]);
});
it("fails loudly when session key is missing", async () => {
  vi.stubEnv("PLAYAOS_SESSION_SECRET", "");
  await expect(sessionCookieWrites(session, [])).rejects.toThrow(/PLAYAOS_SESSION_SECRET/);
});
