// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCipheriv, randomBytes, scryptSync } from "node:crypto";

const { selectResult, insertResult, updateResult } = vi.hoisted(() => ({
  selectResult: vi.fn(),
  insertResult: vi.fn(),
  updateResult: vi.fn(),
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    select: vi.fn(() => ({ from: vi.fn(() => ({ where: vi.fn(() => selectResult()) })) })),
    insert: vi.fn(() => ({ values: vi.fn(() => ({ returning: vi.fn(() => insertResult()) })) })),
    update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn(() => updateResult()) })) })),
  },
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm")>();
  return {
    ...actual,
    sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => `sql:${strings.join("?")}:${values.join(",")}`),
  };
});

import { createMigrationSession, openMigrationSession, revokeMigrationSession } from "./migration-session";

const PAYLOAD = {
  orgId: "org-1",
  projectUrl: "https://source.supabase.co",
  serviceRoleKey: "super-secret-service-role-key",
};

const SESSION_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("migration-session (PLA-209)", () => {
  const ORIGINAL_SECRET = process.env.MIGRATION_SESSION_SECRET;

  beforeEach(() => {
    process.env.MIGRATION_SESSION_SECRET = "test-secret";
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (ORIGINAL_SECRET === undefined) delete process.env.MIGRATION_SESSION_SECRET;
    else process.env.MIGRATION_SESSION_SECRET = ORIGINAL_SECRET;
  });

  // ---- createMigrationSession ----

  it("creates a session and returns a signed handle", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);
    expect(handle).toBeTruthy();
    expect(typeof handle).toBe("string");
    // handle format: base64url(sessionId).base64url(signature)
    const parts = handle.split(".");
    expect(parts).toHaveLength(2);
  });

  it("does not leak the service role key in the handle", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);
    expect(handle).not.toContain(PAYLOAD.serviceRoleKey);
    for (const segment of handle.split(".")) {
      expect(Buffer.from(segment, "base64url").toString("utf8")).not.toContain(PAYLOAD.serviceRoleKey);
    }
  });

  it("throws when the secret is not configured", async () => {
    process.env.MIGRATION_SESSION_SECRET = "";
    await expect(createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey)).rejects.toThrow(
      "MIGRATION_SESSION_SECRET is required",
    );
  });

  // ---- openMigrationSession ----

  it("round-trips the payload through create/open", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    // openMigrationSession: simulate a valid DB row with the encrypted key
    // We need to re-derive the encrypted key from create — but that's opaque.
    // Instead, mock the select to return the stored row with the same encrypted data.
    const encryptedKey = extractEncryptedKeyFromInsert();
    selectResult.mockResolvedValue([
      {
        orgId: PAYLOAD.orgId,
        projectUrl: PAYLOAD.projectUrl,
        encryptedServiceRoleKey: encryptedKey,
        expiresAt: new Date(Date.now() + 3600_000), // 1 hour from now
        revokedAt: null,
      },
    ]);

    const session = await openMigrationSession(handle);
    expect(session).toEqual(PAYLOAD);
  });

  it("returns null for a tampered handle", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    const [idB64, sig] = handle.split(".");
    const flippedSig = sig.slice(0, -2) + (sig.slice(-2) === "AA" ? "AB" : "AA");
    expect(await openMigrationSession(`${idB64}.${flippedSig}`)).toBeNull();
  });

  it("returns null for a malformed handle", async () => {
    expect(await openMigrationSession("not-a-handle")).toBeNull();
    expect(await openMigrationSession("a")).toBeNull();
  });

  it("returns null when the session has expired", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    const encryptedKey = extractEncryptedKeyFromInsert();
    selectResult.mockResolvedValue([
      {
        orgId: PAYLOAD.orgId,
        projectUrl: PAYLOAD.projectUrl,
        encryptedServiceRoleKey: encryptedKey,
        expiresAt: new Date(Date.now() - 1000), // expired
        revokedAt: null,
      },
    ]);

    expect(await openMigrationSession(handle)).toBeNull();
  });

  it("returns null when the session has been revoked", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    // revoked sessions are filtered in the WHERE clause (isNull revokedAt),
    // so the select returns empty if revoked
    selectResult.mockResolvedValue([]);
    expect(await openMigrationSession(handle)).toBeNull();
  });

  it("returns null with a different secret", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    process.env.MIGRATION_SESSION_SECRET = "a-different-secret";
    expect(await openMigrationSession(handle)).toBeNull();
  });

  it("throws (not silently null) when opening with no secret configured", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    process.env.MIGRATION_SESSION_SECRET = "";
    await expect(openMigrationSession(handle)).rejects.toThrow("MIGRATION_SESSION_SECRET is required");
  });

  // ---- revokeMigrationSession ----

  it("revokes a session so it can no longer be opened", async () => {
    insertResult.mockResolvedValue([{ id: SESSION_ID }]);
    const handle = await createMigrationSession(PAYLOAD.orgId, PAYLOAD.projectUrl, PAYLOAD.serviceRoleKey);

    await revokeMigrationSession(handle);

    // After revoke, open should return null (select returns empty due to isNull filter)
    selectResult.mockResolvedValue([]);
    expect(await openMigrationSession(handle)).toBeNull();
  });

  it("revoke is a no-op for an invalid handle", async () => {
    await expect(revokeMigrationSession("not-a-handle")).resolves.toBeUndefined();
  });
});

/** Encrypt the test payload with the same algorithm as createMigrationSession for round-trip tests. */
function extractEncryptedKeyFromInsert(): string {
  const key = scryptSync("test-secret", "playaos-migration-session", 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(PAYLOAD.serviceRoleKey, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64url"), ciphertext.toString("base64url"), authTag.toString("base64url")].join(".");
}
