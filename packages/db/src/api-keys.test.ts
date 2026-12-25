import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockFindMany, mockUpdateWhere, mockInsertReturning } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockFindMany: vi.fn(),
  mockUpdateWhere: vi.fn(),
  mockInsertReturning: vi.fn(),
}));

vi.mock("./client", () => ({
  dbAdmin: {
    query: {
      apiKeys: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
        findMany: (...args: unknown[]) => mockFindMany(...args),
      },
    },
    update: () => ({ set: () => ({ where: (...args: unknown[]) => mockUpdateWhere(...args) }) }),
    insert: () => ({
      values: () => ({
        returning: (...args: unknown[]) => mockInsertReturning(...args),
      }),
    }),
  },
}));

import {
  __resetApiKeyColumnProbe,
  type ApiKeyContext,
  ApiKeyLimitError,
  createApiKey,
  generateApiKey,
  hashApiKey,
  InsufficientScopeError,
  InvalidApiKeyError,
  isActiveKeyLimitError,
  listApiKeys,
  MAX_ACTIVE_API_KEYS_PER_ORG,
  requireScope,
  revokeApiKey,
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
    mockFindMany.mockReset();
    mockUpdateWhere.mockReset();
    mockInsertReturning.mockReset();
    mockUpdateWhere.mockResolvedValue([]);
    __resetApiKeyColumnProbe();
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
    });

    const ctx = await validateApiKey("pk_live_abc123");

    expect(ctx).toEqual({
      orgId: "org-1",
      scopes: ["members:read", "dues:read"],
      keyId: "key-1",
      rateLimitPerMinute: null,
    });
  });

  it("returns the key's per-minute rate limit override when one is set", async () => {
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: new Date().toISOString(),
      rateLimitPerMinute: 3000,
    });

    const ctx = await validateApiKey("pk_live_abc123");

    expect(ctx.rateLimitPerMinute).toBe(3000);
    expect(mockFindFirst.mock.calls[0]?.[0]?.columns).toMatchObject({ rateLimitPerMinute: true });
  });

  describe("before the rate_limit_per_minute migration is applied", () => {
    // Drizzle wraps the driver error; the SQLSTATE is on the cause.
    function missingColumnError(): Error {
      const cause = Object.assign(new Error("column api_keys.rate_limit_per_minute does not exist"), {
        code: "42703",
      });
      return Object.assign(new Error("Failed query: select ..."), { cause });
    }
    const keyRow = { id: "key-1", orgId: "org-1", scopes: [], lastUsedAt: new Date().toISOString() };

    it("retries without the column and returns the default limit (null)", async () => {
      mockFindFirst.mockRejectedValueOnce(missingColumnError()).mockResolvedValueOnce(keyRow);

      const ctx = await validateApiKey("pk_live_abc123");

      expect(ctx).toEqual({ orgId: "org-1", scopes: [], keyId: "key-1", rateLimitPerMinute: null });
      expect(mockFindFirst.mock.calls[1]?.[0]?.columns).not.toHaveProperty("rateLimitPerMinute");
    });

    it("skips the column on later requests instead of failing twice per request", async () => {
      mockFindFirst.mockRejectedValueOnce(missingColumnError()).mockResolvedValue(keyRow);

      await validateApiKey("pk_live_abc123");
      await validateApiKey("pk_live_abc123");

      expect(mockFindFirst).toHaveBeenCalledTimes(3);
      expect(mockFindFirst.mock.calls[2]?.[0]?.columns).not.toHaveProperty("rateLimitPerMinute");
    });

    it("rethrows any other database error", async () => {
      const err = Object.assign(new Error("column api_keys.other does not exist"), { code: "42703" });
      mockFindFirst.mockRejectedValueOnce(err);

      await expect(validateApiKey("pk_live_abc123")).rejects.toBe(err);
      expect(mockFindFirst).toHaveBeenCalledTimes(1);
    });
  });

  it("throttles last_used_at writes (skips update if recent)", async () => {
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
    mockFindFirst.mockResolvedValueOnce({
      id: "key-1",
      orgId: "org-1",
      scopes: [],
      lastUsedAt: oneMinuteAgo.toISOString(),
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
    });

    await validateApiKey("pk_live_abc123");

    expect(mockUpdateWhere).toHaveBeenCalledTimes(1);
  });
});

describe("requireScope", () => {
  it("returns silently when the scope is present", () => {
    const ctx: ApiKeyContext = {
      orgId: "org-1",
      scopes: ["members:read", "dues:write"],
      keyId: "key-1",
      rateLimitPerMinute: null,
    };
    expect(() => requireScope(ctx, "members:read")).not.toThrow();
  });

  it("throws InsufficientScopeError when the scope is missing", () => {
    const ctx: ApiKeyContext = { orgId: "org-1", scopes: ["members:read"], keyId: "key-1", rateLimitPerMinute: null };
    expect(() => requireScope(ctx, "dues:write")).toThrow(InsufficientScopeError);
  });

  it("error message includes the missing scope name", () => {
    const ctx: ApiKeyContext = { orgId: "org-1", scopes: [], keyId: "key-1", rateLimitPerMinute: null };
    expect(() => requireScope(ctx, "shifts:write")).toThrow(/shifts:write/);
  });
});

describe("createApiKey", () => {
  beforeEach(() => {
    mockInsertReturning.mockReset();
  });

  it("returns a raw key and persisted id", async () => {
    mockInsertReturning.mockResolvedValue([{ id: "key-new" }]);

    const out = await createApiKey({
      orgId: "org-1",
      name: "CI",
      scopes: ["members:read"],
      createdByUserId: "user-1",
      expiresAt: new Date("2030-01-01T00:00:00.000Z"),
    });

    expect(out.id).toBe("key-new");
    expect(out.rawKey).toMatch(/^pk_live_[0-9a-f]{48}$/);
    expect(hashApiKey(out.rawKey)).not.toBe(out.rawKey);
    expect(mockInsertReturning).toHaveBeenCalledOnce();
  });

  it("throws when the insert returns no row", async () => {
    mockInsertReturning.mockResolvedValue([]);

    await expect(createApiKey({ orgId: "org-1", name: "x", scopes: ["org:read"], expiresAt: null })).rejects.toThrow(
      "Failed to create API key",
    );
  });

  it("maps the active-key trigger's check_violation to ApiKeyLimitError", async () => {
    const pgError = Object.assign(new Error("api key limit reached"), {
      code: "23514",
      constraint_name: "api_keys_active_key_limit",
    });
    // Drizzle wraps driver errors; the Postgres error is the cause.
    mockInsertReturning.mockRejectedValue(Object.assign(new Error("Failed query"), { cause: pgError }));

    const err = await createApiKey({ orgId: "org-1", name: "x", scopes: ["org:read"] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiKeyLimitError);
    expect((err as Error).message).toBe("You can have at most 10 active API keys. Revoke one first.");
  });

  it("rethrows other database errors unchanged", async () => {
    const other = Object.assign(new Error("check failed"), { code: "23514", constraint_name: "some_other_check" });
    mockInsertReturning.mockRejectedValue(other);

    await expect(createApiKey({ orgId: "org-1", name: "x", scopes: ["org:read"] })).rejects.toBe(other);
  });
});

describe("isActiveKeyLimitError", () => {
  it("matches only 23514 on the api_keys_active_key_limit constraint", () => {
    expect(isActiveKeyLimitError({ code: "23514", constraint_name: "api_keys_active_key_limit" })).toBe(true);
    expect(isActiveKeyLimitError({ code: "P0001", constraint_name: "api_keys_active_key_limit" })).toBe(false);
    expect(isActiveKeyLimitError({ code: "23514" })).toBe(false);
    expect(isActiveKeyLimitError(null)).toBe(false);
  });

  it("keeps the cap at 10, matching the database trigger", () => {
    expect(MAX_ACTIVE_API_KEYS_PER_ORG).toBe(10);
  });
});

describe("revokeApiKey", () => {
  beforeEach(() => {
    mockUpdateWhere.mockReset();
    mockUpdateWhere.mockResolvedValue([]);
  });

  it("calls update with org and key id", async () => {
    await revokeApiKey("org-1", "key-99");

    expect(mockUpdateWhere).toHaveBeenCalledOnce();
  });
});

describe("listApiKeys", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
  });

  it("returns findMany rows for the org", async () => {
    mockFindMany.mockResolvedValue([
      { id: "k1", name: "a", scopes: [], lastUsedAt: null, expiresAt: null, createdAt: "t" },
    ]);

    const rows = await listApiKeys("org-1");

    expect(rows).toHaveLength(1);
    expect(mockFindMany).toHaveBeenCalledOnce();
  });
});
