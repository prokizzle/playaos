// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openMigrationSession, sealMigrationSession } from "./migration-session";

const PAYLOAD = {
  orgId: "org-1",
  projectUrl: "https://source.supabase.co",
  serviceRoleKey: "super-secret-service-role-key",
};

describe("migration-session", () => {
  const ORIGINAL_SECRET = process.env.MIGRATION_SESSION_SECRET;
  beforeEach(() => {
    process.env.MIGRATION_SESSION_SECRET = "test-secret";
  });
  afterEach(() => {
    vi.useRealTimers();
    // Restore the real env so this suite can't leak state into other test files.
    if (ORIGINAL_SECRET === undefined) delete process.env.MIGRATION_SESSION_SECRET;
    else process.env.MIGRATION_SESSION_SECRET = ORIGINAL_SECRET;
  });

  it("round-trips the payload through seal/open", () => {
    const handle = sealMigrationSession(PAYLOAD);
    expect(openMigrationSession(handle)).toEqual(PAYLOAD);
  });

  it("does not leak the service role key in the handle", () => {
    const handle = sealMigrationSession(PAYLOAD);
    expect(handle).not.toContain(PAYLOAD.serviceRoleKey);
    // base64url-decoding any segment must not reveal the key either.
    for (const segment of handle.split(".")) {
      expect(Buffer.from(segment, "base64url").toString("utf8")).not.toContain(PAYLOAD.serviceRoleKey);
    }
  });

  it("returns null for a tampered handle", () => {
    const handle = sealMigrationSession(PAYLOAD);
    const [iv, ciphertext, tag] = handle.split(".");
    const flipped = `${ciphertext.slice(0, -2)}${ciphertext.slice(-2) === "AA" ? "AB" : "AA"}`;
    expect(openMigrationSession(`${iv}.${flipped}.${tag}`)).toBeNull();
  });

  it("returns null for a malformed handle", () => {
    expect(openMigrationSession("not-a-handle")).toBeNull();
    expect(openMigrationSession("a.b")).toBeNull();
  });

  it("returns null once the handle is older than the max age", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-23T00:00:00Z"));
    const handle = sealMigrationSession(PAYLOAD);
    vi.setSystemTime(new Date("2026-06-23T00:31:00Z")); // 31 min later (> 30 min max)
    expect(openMigrationSession(handle)).toBeNull();
  });

  it("does not open a handle sealed with a different secret", () => {
    const handle = sealMigrationSession(PAYLOAD);
    process.env.MIGRATION_SESSION_SECRET = "a-different-secret";
    expect(openMigrationSession(handle)).toBeNull();
  });

  it("throws when the secret is not configured", () => {
    process.env.MIGRATION_SESSION_SECRET = "";
    expect(() => sealMigrationSession(PAYLOAD)).toThrow("MIGRATION_SESSION_SECRET is required");
  });

  it("throws (not silently null) when opening with no secret configured", () => {
    const handle = sealMigrationSession(PAYLOAD);
    process.env.MIGRATION_SESSION_SECRET = "";
    // A missing secret is a misconfiguration, not a tampered handle — it must surface loudly.
    expect(() => openMigrationSession(handle)).toThrow("MIGRATION_SESSION_SECRET is required");
  });
});
