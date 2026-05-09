import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("./client", () => ({
  db: {
    query: { apiKeys: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    update: () => ({ set: () => ({ where: (...args: unknown[]) => mockUpdateWhere(...args) }) }),
  },
}));

import {
  generateApiKey,
  hashApiKey,
  InsufficientScopeError,
  InvalidApiKeyError,
  requireScope,
  validateApiKey,
} from "./api-keys";

describe("generateApiKey", () => {
  it("generates keys with the pk_live_ prefix", () => {
    const key = generateApiKey();
    expect(key).toMatch(/^pk_live_[0-9a-f]{48}$/);
  });

  it("generates unique keys on each call", () => {
    const keys = new Set([generateApiKey(), generateApiKey(), generateApiKey()]);
    expect(keys.size).toBe(3);
  });
});

describe("hashApiKey", () => {
  it("produces a deterministic SHA-256 hex digest", () => {
    const key = "pk_live_test";
    const hash1 = hashApiKey(key);
    const hash2 = hashApiKey(key);
    expect(hash1).toBe(hash2);
    expect(hash1).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces different hashes for different keys", () => {
    expect(hashApiKey("pk_live_a")).not.toBe(hashApiKey("pk_live_b"));
  });
});

describe("validateApiKey", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
    mockUpdateWhere.mockReset();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("rejects malformed keys (missing prefix)", async () => {
    await expect(validateApiKey("not-a-real-key")).rejects.toThrow(InvalidApiKeyError);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("rejects empty keys", async () => {
    await expect(validateApiKey("")).rejects.toThrow(InvalidApiKeyError);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("rejects keys not found in the database (revoked or non-existent)", async () => {
    mockFindFirst.mockResolvedValueOnce(null);

    await expect(validateApiKey("pk_live_abc123")).rejects.toThrow(InvalidApiKeyError);
  });

  it("returns org context when the key is valid", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: ["members:read", "dues:read"],
      lastUsedAt: new Date().toISOString(),
      organization: { plan: "camp" },
    });

    const ctx = await validateApiKey("pk_live_abc123");

    expect(ctx).toEqual({
      orgId: "org-1",
      scopes: ["members:read", "dues:read"],
      keyId: "key-1",
      plan: "camp",
    });
  });

  it("falls back to 'free' and warns when organization.plan is an unrecognized value", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: new Date().toISOString(),
      organization: { plan: "enterprise-future-tier" },
    });

    const ctx = await validateApiKey("pk_live_abc123");

    expect(ctx.plan).toBe("free");
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("enterprise-future-tier"));
    warnSpy.mockRestore();
  });

  it("falls back to 'free' when organization is null (no org row joined)", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: new Date().toISOString(),
      organization: null,
    });

    const ctx = await validateApiKey("pk_live_abc123");

    expect(ctx.plan).toBe("free");
  });

  it("throttles last_used_at writes (skips update if recent)", async () => {
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: oneMinuteAgo.toISOString(),
      organization: { plan: "free" },
    });

    await validateApiKey("pk_live_abc123");

    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("updates last_used_at when the stored value is older than 5 minutes", async () => {
    const now = new Date();
    const tenMinutesAgo = new Date(now.getTime() - 10 * 60 * 1000);
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: tenMinutesAgo.toISOString(),
      organization: { plan: "free" },
    });

    await validateApiKey("pk_live_abc123");

    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
  });

  it("updates last_used_at when it has never been used", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: null,
      organization: { plan: "free" },
    });

    await validateApiKey("pk_live_abc123");

    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
  });
});

describe("requireScope", () => {
  it("returns silently when the scope is present", () => {
    const ctx = { orgId: "org-1", scopes: ["members:read", "dues:write"] as const, keyId: "key-1", plan: "free" };
    expect(() => requireScope(ctx, "members:read")).not.toThrow();
  });

  it("throws InsufficientScopeError when the scope is missing", () => {
    const ctx = { orgId: "org-1", scopes: ["members:read"] as const, keyId: "key-1", plan: "free" };
    expect(() => requireScope(ctx, "dues:write")).toThrow(InsufficientScopeError);
  });

  it("error message includes the missing scope name", () => {
    const ctx = { orgId: "org-1", scopes: [] as const, keyId: "key-1", plan: "free" };
    expect(() => requireScope(ctx, "shifts:write")).toThrow(/shifts:write/);
  });
});
